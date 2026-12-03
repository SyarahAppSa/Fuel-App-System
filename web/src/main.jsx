import React, { useContext, useEffect, useState } from 'react';
import { Me, Title } from './ctx.jsx';
import { createRoot } from 'react-dom/client';
import {
  LayoutDashboard, FileText, Truck, MapPin, Tractor, Nfc, Fuel, Container, FileSignature, CheckSquare, BarChart3, Wallet, Settings as Cog,
  Building2, Menu, Bell, FileSpreadsheet, FileStack, Star, Receipt as ReceiptIcon, QrCode, KeyRound, History, Inbox, Satellite, ChevronLeft, PanelRightClose, PanelRightOpen, Repeat, Gauge, Activity, PiggyBank, CalendarDays, LogOut, Users, Route, ShieldCheck, ClipboardCheck, Package, Boxes, Crown, Headset, UserCog,
} from 'lucide-react';
import '@fontsource-variable/readex-pro';
import './styles.css';
import { api, auth, usePath, navigate, match, useApi, ago, demoEnter, fail, applyPalette, getPalette } from './lib.js';
applyPalette(getPalette());
import { Toaster, Spinner, PalettePicker } from './ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { Documents } from './pages/Orders.jsx';
import { NewOrder } from './pages/NewOrder.jsx';
import { Quotes, Register } from './pages/Quotes.jsx';
import { TripList, TripDetail } from './pages/Trips.jsx';
import { AssetList, AssetReport } from './pages/Assets.jsx';
import NfcTags from './pages/Nfc.jsx';
import { FuelSession, FuelLog, FuelingDetail } from './pages/Fueling.jsx';
import { Tanks, TankDetail } from './pages/Tanks.jsx';
import Approvals from './pages/Approvals.jsx';
import Reports from './pages/Reports.jsx';
import { Projects, Settings } from './pages/Settings.jsx';
import { CarrierOverview, Fleet } from './pages/Carrier.jsx';
import { DriverHome, DriverTrip } from './pages/Driver.jsx';
import Admin from './pages/Admin.jsx';
import { AdminHome, AdminRecords, AdminCompanies, AdminCompany, AdminSearch, AdminOrder, AdminReports, AdminAudit } from './pages/AdminOps.jsx';
import Receipt from './pages/Receipt.jsx';
import Soon from './pages/Soon.jsx';
import Contracts from './pages/Contracts.jsx';
import { DriversList, VehiclesList, InvoicesList } from './pages/Lists.jsx';
import { PurchaseOrders, PurchaseOrderPage } from './pages/Purchase.jsx';
import { ClientRatings, CarrierRatings } from './pages/Ratings.jsx';
import { DistributionBoard, DistributionTrip, MonthlyQuotas } from './pages/Distribution.jsx';
import { Team, InviteAccept, WalletPage, UnifiedReport, AdminPayments } from './pages/Accounts.jsx';
import { Forecast, Recurring, Equipment, Budgets, Finance, Chain, FleetCalendar, Statement } from './pages/Operations.jsx';
import { Carriers, CarrierProfile, ProjectPage, SitePage } from './pages/Booking.jsx';
import { Balances, QrCenter, QrScan } from './pages/AssetTools.jsx';
import { SupportBar, SupportLog, SupportStaff, SupportHome } from './pages/Support.jsx';
import { UserActivity } from './pages/Activity.jsx';
import { AssistantWidget, MySupport } from './pages/Assistant.jsx';
import { SupportInbox } from './pages/SupportInbox.jsx';
import { CxHome, CxMy, CxClearance, CxAssets, CxAsset, CxStock, CxItem, CxNewRequest, CxRequests, CxRequest, CxApprovals, CxContracts, CxContract, PublicContract, CxReports, CxSettings, CxScanRoute, CX_NAV } from './pages/Cx.jsx';
import { SecurityPage, NotifyPrefs, ActionLinkPage, OpsBoardAdmin, MessagingAdmin, AiCosts, FunnelAdmin, RevenueAdmin, GrowthAdmin, ReferralsPage, RefLanding, QueuesAdmin, SecurityAdmin } from './pages/Hub.jsx';
import { OpsBoard, OpsList, OpsProfile, OpsRequests, OpsHandovers, OpsReport, OpsSettings, OpsConsents, PublicConsent, OPS_NAV } from './pages/Ops.jsx';
import { TopupPage } from './pages/Topup.jsx';
import { Tracking } from './pages/Tracking.jsx';
import { TrackingAdmin } from './pages/TrackingAdmin.jsx';


// القائمة الجانبية: عناصر رئيسية قصيرة، وبعضها قائمة فرعية قابلة للطي (مثل لوحة سيارة آب)
const HELP = { to: '/support', label: 'الدعم الفني', icon: Headset };
const ACCOUNT = (extra = []) => ({ label: 'حسابي', icon: ShieldCheck, children: [{ to: '/account/security', label: 'أمان حسابي (التحقق بخطوتين)' }, { to: '/account/notifications', label: 'تفضيلات الإشعارات' }, ...extra] });
const REFER = { to: '/referrals', label: 'ادعُ شركة واكسب', roles: ['client_admin', 'carrier_admin'] };
const CX_GROUP = { label: 'العُهد والطلبات', icon: Package, children: CX_NAV.map(({ to, label, cx }) => ({ to, label, cx })) };
const CX_GROUP_CLIENT = { ...CX_GROUP, children: CX_GROUP.children.filter((c) => c.to !== '/cx/assets') };
const ASSETS_ITEM = { to: '/cx/assets', label: 'الأصول', icon: Boxes, cx: ['assets', 'store', 'reports'] };
const CX_ROLE_NAV = [{ to: '/', label: 'الرئيسية', icon: LayoutDashboard }, ...CX_NAV, ACCOUNT()];
const OPS_GROUP = { label: 'العمليات التشغيلية', icon: ClipboardCheck, children: OPS_NAV.map(([to, label, ops]) => ({ to, label, ops })) };
const TRACK_NAV = (cap) => [['/tracking', 'خريطة الأسطول'], ['/tracking/history', 'سجل المسارات'], ['/tracking/geofences', 'مواقع العميل'], ['/tracking/alerts', 'تنبيهات التتبع'], ['/tracking/reports', 'تقارير التتبع'], ['/tracking/activation', 'تفعيل التتبع']].map(([to, label]) => ({ to, label, cap }));
const HELP_MAIL = { href: 'mailto:support@fuelapp.demo', label: 'الدعم والمساعدة', icon: Headset };
const CLIENT_NAV = [
  { to: '/', label: 'لوحة التحكم', icon: LayoutDashboard },
  ASSETS_ITEM,
  { label: 'النقل والطلبات', icon: Truck, children: [
    { to: '/orders/new', label: 'طلب نقل جديد', cap: 'order.create' },
    { to: '/trips', label: 'الرحلات', cap: 'order.view' },
    { to: '/purchase-orders', label: 'أوامر الشراء المفتوحة', cap: 'order.view' },
    { to: '/recurring', label: 'الطلبات المتكررة', cap: 'order.view' },
    { to: '/carriers', label: 'دليل الناقلين', cap: ['order.create', 'order.view'] },
    { to: '/ratings', label: 'تقييم الناقلين', cap: ['order.create', 'receipt.confirm', 'org.manage'] }] },
  { label: 'المواقع والمخزون', icon: Container, children: [
    { to: '/projects', label: 'المشاريع والمواقع', cap: 'asset.view' },
    { to: '/tanks', label: 'الخزانات والمخزون', cap: 'inventory.view' },
    { to: '/forecast', label: 'توقع النفاد', cap: 'inventory.view' },
    { to: '/distribution', label: 'رحلات توزيع الوقود', cap: ['inventory.view', 'fueling.view'] }] },
  { label: 'المعدات والمركبات', icon: Tractor, children: [
    { to: '/assets', label: 'سجل المعدات والمركبات', cap: 'asset.view' },
    { to: '/equipment', label: 'الاستهلاك والصيانة', cap: 'asset.view' },
    { to: '/balances', label: 'أرصدة المعدات', cap: 'asset.view' },
    { to: '/qr', label: 'رموز QR', cap: ['asset.view', 'inventory.view'] },
    { to: '/nfc', label: 'شرائح NFC', cap: 'nfc.manage' }] },
  { to: '/fuel', label: 'التزويد', icon: Fuel, cap: ['fueling.create', 'fueling.view'] },
  { label: 'التتبع', icon: Satellite, children: TRACK_NAV(['asset.view', 'order.view', 'inventory.view']) },
  OPS_GROUP,
  CX_GROUP_CLIENT,
  ACCOUNT([REFER]),
  { label: 'المالية', icon: Wallet, children: [
    { to: '/wallet/topup', label: 'شحن المحفظة', cap: ['wallet.manage', 'finance.view'] },
    { to: '/wallet', label: 'المحفظة والدفع الآجل', cap: ['wallet.manage', 'finance.view'] },
    { to: '/invoices', label: 'الفواتير الضريبية', cap: 'finance.view' },
    { to: '/finance', label: 'المطابقة الثلاثية', cap: 'finance.view' },
    { to: '/budgets', label: 'الميزانيات', cap: 'report.view' },
    { to: '/contracts', label: 'العقود والباقات', cap: ['order.create', 'report.view', 'finance.view'] }] },
  { to: '/approvals', label: 'الموافقات والاستثناءات', icon: CheckSquare, cap: ['exception.decide', 'fueling.view'] },
  { label: 'التقارير', icon: BarChart3, children: [
    { to: '/reports', label: 'التقارير', cap: ['report.view', 'inventory.view'] },
    { to: '/reports/unified', label: 'التقرير الموحد', cap: ['report.view', 'finance.view'] }] },
  { label: 'المستخدمون', icon: Users, children: [
    { to: '/team', label: 'الفريق والصلاحيات', cap: 'team.manage' },
    { to: '/activity', label: 'سجل دخول المستخدمين', roles: ['client_admin', 'carrier_admin'] }] },
  { to: '/settings', label: 'إعدادات النظام', icon: Cog, cap: 'org.manage' },
  HELP,
];
const CARRIER_NAV = [
  { to: '/', label: 'لوحة التحكم', icon: LayoutDashboard },
  { to: '/trips', label: 'الطلبات والرحلات', icon: Route },
  { label: 'الأسطول', icon: Truck, children: [{ to: '/calendar', label: 'تقويم الأسطول' }, { to: '/drivers', label: 'السائقون' }, { to: '/vehicles', label: 'المركبات' }] },
  { label: 'الأعمال والأسعار', icon: FileSignature, children: [{ to: '/quotes', label: 'طلبات عروض الأسعار' }, { to: '/fleet', label: 'الأسعار والتغطية والشعار' }, { to: '/contracts', label: 'العقود والباقات والسعة' }] },
  { label: 'التتبع', icon: Satellite, children: TRACK_NAV() },
  OPS_GROUP,
  CX_GROUP,
  ACCOUNT([REFER]),
  { to: '/statement', label: 'كشف المستحقات', icon: Wallet },
  { to: '/ratings', label: 'تقييمات العملاء', icon: Star },
  { label: 'المستخدمون', icon: Users, children: [{ to: '/team', label: 'الفريق والصلاحيات', cap: 'team.manage' }, { to: '/activity', label: 'سجل دخول المستخدمين', roles: ['client_admin', 'carrier_admin'] }] },
  HELP,
];
const SUPPLIER_NAV = [{ to: '/', label: 'بوابة المورد', icon: Building2 }, { to: '/account/notifications', label: 'الإشعارات', icon: Bell }, HELP_MAIL];
const DRIVER_NAV = [{ to: '/', label: 'رحلاتي', icon: Truck }, HELP_MAIL];
const RECEIVER_NAV = [{ to: '/', label: 'رحلات موقعي', icon: ClipboardCheck }, HELP];
const ADMIN_NAV = [
  { to: '/', label: 'لوحة التحكم', icon: LayoutDashboard },
  { to: '/admin/companies', label: 'الشركات', icon: Building2 },
  { to: '/admin/search', label: 'الطلبات والرحلات', icon: Route },
  { to: '/admin/payments', label: 'المدفوعات وحجوزات أرامكو', icon: Wallet },
  { to: '/admin/reports', label: 'التقارير', icon: BarChart3 },
  { label: 'الحوكمة', icon: ShieldCheck, children: [{ to: '/admin/approvals', label: 'الاعتماد والوثائق', cap: 'platform.admin' }, { to: '/admin/audit', label: 'سجل التدقيق' }] },
  { to: '/admin/support-inbox', label: 'محادثات وتذاكر الدعم', icon: Inbox },
  { label: 'الدعم الفني', icon: KeyRound, children: [{ to: '/admin/support-staff', label: 'موظفو الدعم وصلاحيات الوصول', cap: 'platform.staff' }, { to: '/admin/support', label: 'سجل الدخول بحساب العملاء' }] },
  { to: '/admin/tracking', label: 'أجهزة التتبع', icon: Satellite },
  { label: 'التشغيل', icon: Activity, children: [{ to: '/admin/ops-board', label: 'لوحة الطوارئ' }, { to: '/admin/queues', label: 'طوابير العمل' }] },
  { label: 'النمو والإيرادات', icon: BarChart3, children: [{ to: '/admin/revenue', label: 'الإيرادات', cap: 'platform.finance' }, { to: '/admin/funnel', label: 'قمع العملاء والتفعيل' }, { to: '/admin/growth', label: 'الكوبونات والدعوات' }] },
  { label: 'القنوات والذكاء', icon: Inbox, children: [{ to: '/admin/messaging', label: 'واتساب والإيميل' }, { to: '/admin/ai', label: 'تكلفة الذكاء الاصطناعي' }] },
  { label: 'الأمان', icon: KeyRound, children: [{ to: '/admin/security', label: 'أمان الإدارة' }, { to: '/account/security', label: 'أمان حسابي' }, { to: '/account/notifications', label: 'تفضيلات الإشعارات' }] },
  { to: '/activity', label: 'سجل دخول المستخدمين', icon: History },
];
const SUPPORT_NAV = [{ to: '/', label: 'حسابات العملاء', icon: Building2 }, { to: '/admin/support-inbox', label: 'محادثات وتذاكر الدعم', icon: Inbox }, { to: '/admin/queues', label: 'طوابير العمل', icon: Activity }, ACCOUNT()];

/** القائمة الجانبية المختصرة: عنصر واحد أو مجموعة قابلة للطي، وتُطوى الشريحة كلها إلى أيقونات */
function SideNav({ nav, me, path, collapsed, onExpand }) {
  const has = (cap) => !cap || (Array.isArray(cap) ? cap : [cap]).some((c) => me.caps.includes(c));
  const opsOk = (k) => !k || (k === 'admin' ? ['client_admin', 'carrier_admin'].includes(me.role) : (me.ops || []).includes(k));
  const cxOk = (k) => !k || k.some((x) => (me.cx || []).includes(x));
  const ok = (it) => has(it.cap) && opsOk(it.ops) && cxOk(it.cx) && (!it.roles || (it.roles.includes(me.role) && !me.scope_branch_id && !me.scope_project_id));
  const items = nav.map((it) => (it.children ? { ...it, children: it.children.filter(ok) } : it)).filter((it) => (it.children ? it.children.length : ok(it)));
  const flat = items.flatMap((it) => it.children || [it]).filter((x) => x.to);
  const pp = path.split('?')[0];
  const hit = flat.filter((x) => (x.to === '/' ? pp === '/' : pp === x.to.replace('/new', '') || pp.startsWith(x.to.replace('/new', '') + '/') || pp === x.to)).sort((x, y) => y.to.length - x.to.length)[0];
  activeNav = hit?.to;
  const activeGroup = items.find((it) => it.children?.some((c) => c.to === activeNav))?.label;
  const [open, setOpen] = useState(() => (activeGroup ? { [activeGroup]: true } : {}));
  useEffect(() => { if (activeGroup) setOpen((o) => ({ ...o, [activeGroup]: true })); }, [activeGroup]);
  const go = (to) => (e) => { e.preventDefault(); navigate(to); };
  return (
    <nav>
      {items.map((it) => {
        if (!it.children) return it.href
          ? <a key={it.label} href={it.href} className="item" title={it.label}><it.icon size={20} /><span className="lbl">{it.label}</span></a>
          : <a key={it.to} href={it.to} title={it.label} className={'item' + (activeNav === it.to ? ' on' : '')} onClick={go(it.to)}><it.icon size={20} /><span className="lbl">{it.label}</span></a>;
        const isOpen = !!open[it.label] && !collapsed; const inside = activeGroup === it.label;
        return (
          <div key={it.label} className={'grp-item' + (isOpen ? ' open' : '')}>
            <button type="button" title={it.label} className={'item' + (inside && (!isOpen || collapsed) ? ' on' : inside ? ' inside' : '')}
              onClick={() => { if (collapsed) { onExpand(); setOpen({ ...open, [it.label]: true }); } else setOpen({ ...open, [it.label]: !open[it.label] }); }} aria-expanded={isOpen}>
              <it.icon size={20} /><span className="lbl">{it.label}</span><ChevronLeft size={17} className="chev" />
            </button>
            {isOpen && <div className="sub">{it.children.map((c) => <a key={c.to} href={c.to} className={'sub-item' + (activeNav === c.to ? ' on' : '')} onClick={go(c.to)}>{c.label}</a>)}</div>}
          </div>
        );
      })}
    </nav>
  );
}

function routes(me) {
  const t = me.company.type, role = me.role;
  if (t === 'platform' && role === 'platform_support') return [['/', SupportHome], ['/admin/support-inbox', SupportInbox], ['/admin/queues', QueuesAdmin], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs]];
  if (t === 'platform') return [['/admin/ops-board', OpsBoardAdmin], ['/admin/messaging', MessagingAdmin], ['/admin/ai', AiCosts], ['/admin/funnel', FunnelAdmin], ['/admin/revenue', RevenueAdmin], ['/admin/growth', GrowthAdmin], ['/admin/queues', QueuesAdmin], ['/admin/security', SecurityAdmin], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs], ['/', AdminHome], ['/admin/records', AdminRecords], ['/admin/companies', AdminCompanies], ['/admin/companies/:id', AdminCompany], ['/admin/search', AdminSearch],
    ['/admin/orders/:id', AdminOrder], ['/admin/reports', AdminReports], ['/admin/audit', AdminAudit], ['/admin/support', SupportLog], ['/admin/tracking', TrackingAdmin], ['/admin/support-inbox', SupportInbox], ['/activity', UserActivity], ['/admin/support-staff', SupportStaff], ['/admin/approvals', Admin], ['/admin/payments', AdminPayments], ['/trips', TripList], ['/trips/:id', TripDetail], ['/trips/:id/chain', Chain]];
  if (t === 'supplier') return [['/', SupplierHome], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs]];
  if (role === 'driver') return [['/', DriverHome], ['/trips/:id', DriverTrip], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs]];
  if (['employee', 'storekeeper', 'line_manager'].includes(role)) return [['/', CxHome], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs], ['/cx', CxReports], ['/cx/my', CxMy], ['/cx/clearance/:mid', CxClearance], ['/cx/assets', CxAssets], ['/cx/assets/:id', CxAsset], ['/cx/stock', CxStock], ['/cx/stock/items/:id', CxItem], ['/cx/requests', CxRequests], ['/cx/requests/new', CxNewRequest], ['/cx/requests/:id', CxRequest], ['/cx/approvals', CxApprovals], ['/cx/contracts', CxContracts], ['/cx/contracts/:id', CxContract], ['/cx/reports', CxReports], ['/cx/settings', CxSettings], ['/x/:token', CxScanRoute], ['/support', MySupport]];
  if (role === 'hr_officer') return [['/', OpsBoard], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs], ['/cx', CxReports], ['/cx/my', CxMy], ['/cx/clearance/:mid', CxClearance], ['/cx/assets', CxAssets], ['/cx/assets/:id', CxAsset], ['/cx/stock', CxStock], ['/cx/stock/items/:id', CxItem], ['/cx/requests', CxRequests], ['/cx/requests/new', CxNewRequest], ['/cx/requests/:id', CxRequest], ['/cx/approvals', CxApprovals], ['/cx/contracts', CxContracts], ['/cx/contracts/:id', CxContract], ['/cx/reports', CxReports], ['/cx/settings', CxSettings], ['/x/:token', CxScanRoute], ['/ops', OpsBoard], ['/ops/list', OpsList], ['/ops/profile/:type/:id', OpsProfile], ['/ops/requests', OpsRequests], ['/ops/handovers', OpsHandovers], ['/ops/report', OpsReport], ['/ops/settings', OpsSettings], ['/ops/consents', OpsConsents], ['/support', MySupport]];
  if (t === 'carrier') return [['/', CarrierOverview], ['/trips', TripList], ['/trips/:id', TripDetail], ['/fleet', Fleet], ['/contracts', Contracts], ['/quotes', Quotes], ['/calendar', FleetCalendar], ['/team', Team], ['/activity', UserActivity], ['/support', MySupport], ['/tracking', Tracking], ['/tracking/:tab', Tracking], ['/ratings', CarrierRatings], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs], ['/referrals', ReferralsPage], ['/cx', CxReports], ['/cx/my', CxMy], ['/cx/clearance/:mid', CxClearance], ['/cx/assets', CxAssets], ['/cx/assets/:id', CxAsset], ['/cx/stock', CxStock], ['/cx/stock/items/:id', CxItem], ['/cx/requests', CxRequests], ['/cx/requests/new', CxNewRequest], ['/cx/requests/:id', CxRequest], ['/cx/approvals', CxApprovals], ['/cx/contracts', CxContracts], ['/cx/contracts/:id', CxContract], ['/cx/reports', CxReports], ['/cx/settings', CxSettings], ['/x/:token', CxScanRoute], ['/ops', OpsBoard], ['/ops/list', OpsList], ['/ops/profile/:type/:id', OpsProfile], ['/ops/requests', OpsRequests], ['/ops/handovers', OpsHandovers], ['/ops/report', OpsReport], ['/ops/settings', OpsSettings], ['/ops/consents', OpsConsents], ['/drivers', DriversList], ['/vehicles', VehiclesList], ['/statement', Statement], ['/trips/:id/chain', Chain]];
  if (role === 'site_receiver') return [['/', TripList], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs], ['/support', MySupport], ['/trips', TripList], ['/trips/:id', TripDetail], ['/sites/:id', SitePage]];
  return [
    ['/', role === 'fuel_supervisor' ? FuelSession : Dashboard], ['/dashboard', Dashboard], ['/orders/new', NewOrder], ['/documents', Documents], ['/trips', TripList], ['/trips/:id', TripDetail],
    ['/projects', Projects], ['/assets', AssetList], ['/assets/:id', AssetReport], ['/nfc', NfcTags], ['/fuel', FuelSession], ['/fuel/log', FuelLog], ['/fuelings/:id', FuelingDetail],
    ['/tanks', Tanks], ['/tanks/:id', TankDetail], ['/approvals', Approvals], ['/reports', Reports], ['/settings', Settings], ['/contracts', Contracts], ['/finance', Finance], ['/invoices', InvoicesList], ['/purchase-orders', PurchaseOrders], ['/ratings', ClientRatings], ['/distribution', DistributionBoard], ['/distribution/quotas', MonthlyQuotas], ['/distribution/:id', DistributionTrip], ['/purchase-orders/:id', PurchaseOrderPage], ['/wallet', WalletPage], ['/wallet/topup', TopupPage], ['/reports/unified', UnifiedReport], ['/team', Team], ['/activity', UserActivity], ['/support', MySupport], ['/tracking', Tracking], ['/tracking/:tab', Tracking], ['/forecast', Forecast], ['/recurring', Recurring], ['/equipment', Equipment], ['/budgets', Budgets], ['/trips/:id/chain', Chain],
    ['/balances', Balances], ['/qr', QrCenter], ['/q/:token', QrScan], ['/account/security', SecurityPage], ['/account/notifications', NotifyPrefs], ['/referrals', ReferralsPage], ['/cx', CxReports], ['/cx/my', CxMy], ['/cx/clearance/:mid', CxClearance], ['/cx/assets', CxAssets], ['/cx/assets/:id', CxAsset], ['/cx/stock', CxStock], ['/cx/stock/items/:id', CxItem], ['/cx/requests', CxRequests], ['/cx/requests/new', CxNewRequest], ['/cx/requests/:id', CxRequest], ['/cx/approvals', CxApprovals], ['/cx/contracts', CxContracts], ['/cx/contracts/:id', CxContract], ['/cx/reports', CxReports], ['/cx/settings', CxSettings], ['/x/:token', CxScanRoute], ['/ops', OpsBoard], ['/ops/list', OpsList], ['/ops/profile/:type/:id', OpsProfile], ['/ops/requests', OpsRequests], ['/ops/handovers', OpsHandovers], ['/ops/report', OpsReport], ['/ops/settings', OpsSettings], ['/ops/consents', OpsConsents],
    ['/carriers', Carriers], ['/carriers/:id', CarrierProfile], ['/projects/:id', ProjectPage], ['/sites/:id', SitePage],
  ];
}

/** بوابة المورد: الوحدة مؤجلة في هذا الإصدار — صفحة توضيحية بدل شاشات العميل */
function SupplierHome() {
  const me = useContext(Me);
  return (
    <>
      <Title sub={me.company.name}>بوابة المورد</Title>
      <div className="card"><div className="card-b stack">
        <div className="alert info">حسابك كمورد وقود معتمد على هجوم. بوابة الموردين (عروض الأسعار وكميات التوريد) قيد الإطلاق، وسنبلغك فور تفعيلها.</div>
        <div><b>ماذا تقدر تسوي الآن؟</b></div>
        <ul style={{ margin: 0, paddingInlineStart: 20, lineHeight: 2 }}>
          <li>ضبط الأمان والتحقق بخطوتين من «حسابي».</li>
          <li>اختيار قنوات الإشعارات (واتساب أو البريد).</li>
          <li>التواصل مع فريق هجوم من «الدعم والمساعدة» في القائمة.</li>
        </ul>
        <div className="row"><button className="btn outline" onClick={() => navigate('/account/security')}>الأمان والتحقق بخطوتين</button><button className="btn outline" onClick={() => navigate('/account/notifications')}>الإشعارات</button></div>
      </div></div>
    </>
  );
}

let activeNav = null;
function Shell({ me, reloadMe, openDemo }) {
  const accounts = useApi(openDemo ? '/demo-accounts' : null, [openDemo]);
  const enterAs = async (email) => { try { await demoEnter(email); navigate('/'); reloadMe(); } catch (e) { fail(e); } };
  const path = usePath();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('hj_side') === 'mini'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('hj_side', collapsed ? 'mini' : 'full'); } catch {} }, [collapsed]);
  const [bell, setBell] = useState(false);
  const notes = useApi(bell ? '/notifications' : null, [bell]);
  const nav = ['employee', 'storekeeper', 'line_manager'].includes(me.role) ? [...CX_ROLE_NAV, HELP] : me.role === 'hr_officer' ? [OPS_GROUP, CX_GROUP, HELP] : me.role === 'platform_support' ? SUPPORT_NAV : me.company.type === 'platform' ? ADMIN_NAV : me.company.type === 'supplier' ? SUPPLIER_NAV : me.role === 'driver' ? DRIVER_NAV : me.company.type === 'carrier' ? CARRIER_NAV : me.role === 'site_receiver' ? RECEIVER_NAV : CLIENT_NAV;
  let page = null, params = {};
  for (const [p, C] of routes(me)) { const m = match(p, path); if (m) { page = C; params = m; break; } }
  const Page = page || (() => <div className="empty">الصفحة غير موجودة</div>);
  if (me.security?.restricted === '2fa_setup') return <Me.Provider value={me}><SecurityPage forced /></Me.Provider>;
  const switchTo = async (id) => { const r = await api('/auth/switch', { method: 'POST', body: { membership_id: id } }); auth.token = r.token; navigate('/'); reloadMe(); };
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch {} auth.token = null; try { sessionStorage.setItem('hj_manual', '1'); } catch {} location.href = '/'; };
  useEffect(() => setOpen(false), [path]);
  const initials = (me.company.name.replace(/[()]/g, '').split(/\s+/).find((w) => !['شركة', 'مصنع', 'مؤسسة'].includes(w)) || 'ه').replace(/^ال/, '')[0];
  return (
    <Me.Provider value={me}>
      <div className={'shell' + (collapsed ? ' mini' : '')}>
        <aside className={'side' + (open ? ' open' : '') + (collapsed ? ' collapsed' : '')}>
          <div className="logo">
            <div className="brand"><img src="/brand/logo-mark.png" className="brand-logo" alt="هجوم" /><div className="lbl"><b>هجوم</b><small>HOJOOM</small></div></div>
            <button className="collapse-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'توسيع القائمة' : 'طي القائمة'} title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}>{collapsed ? <PanelRightOpen size={20} /> : <PanelRightClose size={20} />}</button>
          </div>
          <SideNav nav={nav} me={me} path={path} collapsed={collapsed} onExpand={() => setCollapsed(false)} />
          <div className="me">
            <div className="me-row"><div className="av">{initials}</div><div className="lbl"><div style={{ color: 'var(--ink)', fontWeight: 600 }}>{me.user.name}</div><div>{me.role_ar}</div></div></div>
            {me.memberships.length > 1 && !me.support && !collapsed && (
              <select value={me.current_membership} onChange={(e) => switchTo(e.target.value)} aria-label="تبديل الشركة">
                {me.memberships.map((m) => <option key={m.id} value={m.id}>{m.company_name} — {m.role_ar}</option>)}
              </select>
            )}
            {!collapsed && <div style={{ marginTop: 8 }}><PalettePicker /></div>}
          </div>
        </aside>
        <div className="main">
          {me.support ? <SupportBar me={me} reloadMe={reloadMe} /> : <div className="rolebar"><UserCog size={18} /><span className="grow">أنت تستخدم حساب {me.role_ar} في {me.company.name}{openDemo && <span className="rb-long"> — وضع العرض: الدخول بلا كلمة مرور</span>}</span><span className="demo-badge" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', borderColor: 'rgba(255,255,255,.25)' }}>بيانات تجريبية</span><button onClick={logout}>خروج</button></div>}
          <div className="top">
            <button className="circle-btn menu-btn" onClick={() => setOpen(!open)} aria-label="القائمة"><Menu size={20} /></button>
            <div id="page-title" className="grow" />
            <div style={{ position: 'relative' }}>
              <button className="circle-btn" onClick={() => { setBell(!bell); if (!bell && me.unread && !me.support) api('/notifications/read', { method: 'POST' }).then(reloadMe); }} aria-label="الإشعارات">
                <Bell size={19} />{me.unread > 0 && <span className="badge">{me.unread}</span>}
              </button>
              {bell && (
                <div className="card" style={{ position: 'absolute', insetInlineEnd: 0, top: 52, width: 340, maxHeight: 420, overflowY: 'auto', zIndex: 30 }}>
                  {(notes.data || []).length === 0 ? <div className="empty">لا توجد إشعارات</div> : notes.data.map((x) => (
                    <a key={x.id} href={x.link} onClick={(e) => { e.preventDefault(); setBell(false); navigate(x.link.replace('/carrier', '')); }} style={{ display: 'block', padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{x.title}</div><div className="small muted">{x.body} · {ago(x.created_at)}</div>
                    </a>
                  ))}
                </div>
              )}
            </div>
            {openDemo && !me.support && accounts.data && (
              <select className="input demo-switch" style={{ width: 'auto', maxWidth: 260, borderRadius: 22 }} value={me.user.email} onChange={(e) => enterAs(e.target.value)} aria-label="تبديل الحساب بلا كلمة مرور" title="وضع العرض: تبديل الحساب بلا كلمة مرور">
                {[...new Map(accounts.data.map((a) => [a.email, a])).values()].map((a) => <option key={a.email} value={a.email}>{a.name} — {a.role_ar} · {a.company}</option>)}
              </select>
            )}
            <div className="who"><span className="nm">{me.user.name}</span><span className="av">{me.user.name.replace(/^م\.\s*/, '')[0]}</span></div>
          </div>
          <div className="content">{me.banner && <div className="alert warn mb" data-banner>📢 {me.banner}</div>}<Page {...params} key={path.split('?')[0]} /></div>
        </div>
      </div>
      {open && <div className="modal-bg" style={{ zIndex: 55, background: 'rgba(0,0,0,.3)' }} onClick={() => setOpen(false)} />}
      <AssistantWidget />
    </Me.Provider>
  );
}

const PORTALS = {
  '/portal/admin': { email: 'admin@fuelapp.demo', home: '/' },
  '/portal/support': { email: 'support1@fuelapp.demo', home: '/' },
  '/portal/company': { email: 'client1@fuelapp.demo', home: '/' },
  '/portal/carrier': { email: 'carrier1@fuelapp.demo', home: '/' },
  '/portal/driver': { email: 'driver1@fuelapp.demo', home: '/' },
  '/portal/site': { email: 'receiver1@fuelapp.demo', home: '/' },
};

// مصدر الزيارة الأولى (utm والمُحيل) لقمع التسويق — بلا بيانات شخصية
try { if (!localStorage.getItem('fa_src')) { const u = new URLSearchParams(location.search); const src = { first_at: new Date().toISOString(), landing: location.pathname, referrer: document.referrer && !document.referrer.startsWith(location.origin) ? document.referrer : '' }; for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) if (u.get(k)) src[k] = u.get(k); if (u.get('ref')) localStorage.setItem('fa_ref', u.get('ref')); localStorage.setItem('fa_src', JSON.stringify(src)); } else if (new URLSearchParams(location.search).get('ref')) localStorage.setItem('fa_ref', new URLSearchParams(location.search).get('ref')); } catch {}
function App() {
  const path = usePath();
  const [me, setMe] = useState(undefined);
  const [open, setOpen] = useState(false);
  const load = async () => {
    // روابط مباشرة لكل بوابة: /portal/admin · /portal/company · /portal/carrier · /portal/driver
    const portal = PORTALS[location.pathname.replace(/\/+$/, '')];
    if (portal) {
      const cfg = await api('/demo/config').catch(() => ({ open: false }));
      setOpen(cfg.open);
      if (cfg.open) { try { await demoEnter(portal.email); history.replaceState(null, '', portal.home); } catch { return setMe(null); } }
      else { auth.token = null; history.replaceState(null, '', '/?email=' + encodeURIComponent(portal.email)); return setMe(null); }
    }
    if (!auth.token) {
      const cfg = await api('/demo/config').catch(() => ({ open: false }));
      setOpen(cfg.open);
      let manual = false; try { manual = sessionStorage.getItem('hj_manual') === '1'; } catch {}
      if (cfg.open && !manual) { try { await demoEnter(); } catch { return setMe(null); } }
      else return setMe(null);
    }
    return api('/me').then((m) => { setMe(m); api('/demo/config').then((c) => setOpen(c.open)).catch(() => {}); }).catch(() => setMe(null));
  };
  useEffect(() => { load(); }, []);
  const r = match('/r/:token', path);
  if (r) return <Receipt token={r.token} />;
  if (path.split('?')[0] === '/register') return <Register />;
  const rl = match('/i/:code', path);
  if (rl) return <RefLanding code={rl.code} />;
  const al = match('/a/:token', path);
  if (al) return <ActionLinkPage token={al.token} />;
  const pc = match('/cs/:token', path);
  if (pc) return <PublicContract token={pc.token} />;
  const cs = match('/consent/:token', path);
  if (cs) return <PublicConsent token={cs.token} />;
  const iv = match('/invite/:token', path);
  if (iv) return <InviteAccept token={iv.token} />;
  if (me === undefined) return <Spinner />;
  if (!me) return <Login onDone={load} open={open} />;
  return <Shell me={me} reloadMe={load} openDemo={open} />;
}

createRoot(document.getElementById('root')).render(<><App /><Toaster /></>);
