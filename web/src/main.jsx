import React, { useEffect, useState } from 'react';
import { Me } from './ctx.jsx';
import { createRoot } from 'react-dom/client';
import {
  LayoutDashboard, FileText, Truck, MapPin, Tractor, Nfc, Fuel, Container, FileSignature, CheckSquare, BarChart3, Wallet, Settings as Cog,
  Building2, Menu, Bell, FileSpreadsheet, FileStack, Star, Receipt as ReceiptIcon, QrCode, KeyRound, History, Repeat, Gauge, Activity, PiggyBank, CalendarDays, LogOut, Users, Route, ShieldCheck, ClipboardCheck, Crown, Headset, UserCog,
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


const CLIENT_NAV = [
  { grp: 'مركز القيادة' },
  { to: '/', label: 'نظرة عامة', icon: LayoutDashboard },
  { grp: 'النقل' },
  { to: '/orders/new', label: 'طلب نقل جديد', icon: FileText, cap: 'order.create' },
  { to: '/trips', label: 'الرحلات', icon: Truck, cap: 'order.view' },
  { to: '/purchase-orders', label: 'أوامر الشراء المفتوحة', icon: FileStack, cap: 'order.view' },
  { to: '/recurring', label: 'الطلبات المتكررة', icon: Repeat, cap: 'order.view' },
  { to: '/carriers', label: 'دليل الناقلين', icon: Building2, cap: ['order.create', 'order.view'] },
  { to: '/ratings', label: 'تقييم الناقلين', icon: Star, cap: ['order.create', 'receipt.confirm', 'org.manage'] },
  { to: '/contracts', label: 'العقود والباقات', icon: FileSignature, cap: ['order.create', 'report.view', 'finance.view'] },
  { grp: 'الموقع والمعدات' },
  { to: '/projects', label: 'المشاريع والمواقع', icon: MapPin, cap: 'asset.view' },
  { to: '/tanks', label: 'الخزانات والمخزون', icon: Container, cap: 'inventory.view' },
  { to: '/forecast', label: 'توقع النفاد', icon: Gauge, cap: 'inventory.view' },
  { to: '/fuel', label: 'التزويد', icon: Fuel, cap: ['fueling.create', 'fueling.view'] },
  { to: '/distribution', label: 'رحلات توزيع الوقود', icon: Truck, cap: ['inventory.view', 'fueling.view'] },
  { to: '/equipment', label: 'المعدات والاستهلاك', icon: Activity, cap: 'asset.view' },
  { to: '/assets', label: 'المعدات والمركبات', icon: Tractor, cap: 'asset.view' },
  { to: '/balances', label: 'أرصدة المعدات', icon: Wallet, cap: 'asset.view' },
  { to: '/qr', label: 'رموز QR', icon: QrCode, cap: ['asset.view', 'inventory.view'] },
  { to: '/nfc', label: 'شرائح NFC', icon: Nfc, cap: 'nfc.manage' },
  { grp: 'المالية والرقابة' },
  { to: '/wallet', label: 'المحفظة والدفع الآجل', icon: Wallet, cap: ['wallet.manage', 'finance.view'] },
  { to: '/invoices', label: 'الفواتير الضريبية', icon: ReceiptIcon, cap: 'finance.view' },
  { to: '/finance', label: 'المطابقة الثلاثية', icon: FileText, cap: 'finance.view' },
  { to: '/budgets', label: 'الميزانيات', icon: PiggyBank, cap: 'report.view' },
  { to: '/approvals', label: 'الموافقات والاستثناءات', icon: CheckSquare, cap: ['exception.decide', 'fueling.view'] },
  { to: '/reports/unified', label: 'التقرير الموحد', icon: FileSpreadsheet, cap: ['report.view', 'finance.view'] },
  { to: '/reports', label: 'التقارير', icon: BarChart3, cap: ['report.view', 'inventory.view'] },
  { grp: 'الإدارة' },
  { to: '/team', label: 'الفريق والصلاحيات', icon: Users, cap: 'team.manage' },
  { to: '/activity', label: 'سجل دخول المستخدمين', icon: History, roles: ['client_admin', 'carrier_admin'] },
  { to: '/settings', label: 'الإعدادات', icon: Cog, cap: 'org.manage' },
];
const CARRIER_NAV = [
  { grp: 'مركز القيادة' },
  { to: '/', label: 'نظرة عامة', icon: LayoutDashboard },
  { grp: 'التشغيل' },
  { to: '/trips', label: 'الطلبات والرحلات', icon: Route },
  { to: '/calendar', label: 'تقويم الأسطول', icon: CalendarDays },
  { to: '/drivers', label: 'السائقون', icon: Users },
  { to: '/vehicles', label: 'المركبات', icon: Truck },
  { to: '/quotes', label: 'طلبات عروض الأسعار', icon: FileText },
  { grp: 'الأعمال' },
  { to: '/fleet', label: 'الأسعار والتغطية والشعار', icon: Route },
  { to: '/contracts', label: 'العقود والباقات والسعة', icon: FileSignature },
  { to: '/statement', label: 'كشف المستحقات', icon: Wallet },
  { to: '/ratings', label: 'تقييمات العملاء', icon: Star },
  { to: '/team', label: 'الفريق والصلاحيات', icon: Users, cap: 'team.manage' },
  { to: '/activity', label: 'سجل دخول المستخدمين', icon: History, roles: ['client_admin', 'carrier_admin'] },
];
const DRIVER_NAV = [{ grp: 'السائق' }, { to: '/', label: 'رحلاتي', icon: Truck }];
const RECEIVER_NAV = [{ grp: 'مستلم الموقع' }, { to: '/', label: 'رحلات موقعي', icon: ClipboardCheck }];
const ADMIN_NAV = [{ grp: 'إدارة فيول آب' }, { to: '/', label: 'مركز التشغيل', icon: LayoutDashboard }, { to: '/admin/search', label: 'الطلبات والرحلات', icon: Route },
  { to: '/admin/companies', label: 'الشركات', icon: Building2 }, { to: '/admin/payments', label: 'المدفوعات وحجوزات أرامكو', icon: Wallet }, { to: '/admin/reports', label: 'التقارير', icon: BarChart3 },
  { grp: 'الحوكمة' }, { to: '/admin/approvals', label: 'الاعتماد والوثائق', icon: ShieldCheck, cap: 'platform.admin' }, { to: '/admin/audit', label: 'سجل التدقيق', icon: ClipboardCheck },
  { to: '/admin/support-staff', label: 'موظفو الدعم وصلاحيات الوصول', icon: KeyRound, cap: 'platform.staff' },
  { to: '/admin/support', label: 'سجل الدخول إلى حسابات العملاء', icon: Headset },
  { to: '/activity', label: 'سجل دخول المستخدمين', icon: History }];
const SUPPORT_NAV = [{ grp: 'الدعم الفني' }, { to: '/', label: 'حسابات العملاء', icon: Building2 }];

function routes(me) {
  const t = me.company.type, role = me.role;
  if (t === 'platform' && role === 'platform_support') return [['/', SupportHome]];
  if (t === 'platform') return [['/', AdminHome], ['/admin/records', AdminRecords], ['/admin/companies', AdminCompanies], ['/admin/companies/:id', AdminCompany], ['/admin/search', AdminSearch],
    ['/admin/orders/:id', AdminOrder], ['/admin/reports', AdminReports], ['/admin/audit', AdminAudit], ['/admin/support', SupportLog], ['/activity', UserActivity], ['/admin/support-staff', SupportStaff], ['/admin/approvals', Admin], ['/admin/payments', AdminPayments], ['/trips', TripList], ['/trips/:id', TripDetail], ['/trips/:id/chain', Chain]];
  if (role === 'driver') return [['/', DriverHome], ['/trips/:id', DriverTrip]];
  if (t === 'carrier') return [['/', CarrierOverview], ['/trips', TripList], ['/trips/:id', TripDetail], ['/fleet', Fleet], ['/contracts', Contracts], ['/quotes', Quotes], ['/calendar', FleetCalendar], ['/team', Team], ['/activity', UserActivity], ['/ratings', CarrierRatings], ['/drivers', DriversList], ['/vehicles', VehiclesList], ['/statement', Statement], ['/trips/:id/chain', Chain]];
  if (role === 'site_receiver') return [['/', TripList], ['/trips', TripList], ['/trips/:id', TripDetail], ['/sites/:id', SitePage]];
  return [
    ['/', role === 'fuel_supervisor' ? FuelSession : Dashboard], ['/dashboard', Dashboard], ['/orders/new', NewOrder], ['/documents', Documents], ['/trips', TripList], ['/trips/:id', TripDetail],
    ['/projects', Projects], ['/assets', AssetList], ['/assets/:id', AssetReport], ['/nfc', NfcTags], ['/fuel', FuelSession], ['/fuel/log', FuelLog], ['/fuelings/:id', FuelingDetail],
    ['/tanks', Tanks], ['/tanks/:id', TankDetail], ['/approvals', Approvals], ['/reports', Reports], ['/settings', Settings], ['/contracts', Contracts], ['/finance', Finance], ['/invoices', InvoicesList], ['/purchase-orders', PurchaseOrders], ['/ratings', ClientRatings], ['/distribution', DistributionBoard], ['/distribution/quotas', MonthlyQuotas], ['/distribution/:id', DistributionTrip], ['/purchase-orders/:id', PurchaseOrderPage], ['/wallet', WalletPage], ['/reports/unified', UnifiedReport], ['/team', Team], ['/activity', UserActivity], ['/forecast', Forecast], ['/recurring', Recurring], ['/equipment', Equipment], ['/budgets', Budgets], ['/trips/:id/chain', Chain],
    ['/balances', Balances], ['/qr', QrCenter], ['/q/:token', QrScan],
    ['/carriers', Carriers], ['/carriers/:id', CarrierProfile], ['/projects/:id', ProjectPage], ['/sites/:id', SitePage],
  ];
}

let activeNav = null;
function Shell({ me, reloadMe, openDemo }) {
  const accounts = useApi(openDemo ? '/demo-accounts' : null, [openDemo]);
  const enterAs = async (email) => { try { await demoEnter(email); navigate('/'); reloadMe(); } catch (e) { fail(e); } };
  const path = usePath();
  const [open, setOpen] = useState(false);
  const [bell, setBell] = useState(false);
  const notes = useApi(bell ? '/notifications' : null, [bell]);
  const nav = me.role === 'platform_support' ? SUPPORT_NAV : me.company.type === 'platform' ? ADMIN_NAV : me.role === 'driver' ? DRIVER_NAV : me.company.type === 'carrier' ? CARRIER_NAV : me.role === 'site_receiver' ? RECEIVER_NAV : CLIENT_NAV;
  const has = (cap) => !cap || (Array.isArray(cap) ? cap : [cap]).some((c) => me.caps.includes(c));
  let page = null, params = {};
  for (const [p, C] of routes(me)) { const m = match(p, path); if (m) { page = C; params = m; break; } }
  const Page = page || (() => <div className="empty">الصفحة غير موجودة</div>);
  const switchTo = async (id) => { const r = await api('/auth/switch', { method: 'POST', body: { membership_id: id } }); auth.token = r.token; navigate('/'); reloadMe(); };
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch {} auth.token = null; try { sessionStorage.setItem('hj_manual', '1'); } catch {} location.href = '/'; };
  useEffect(() => setOpen(false), [path]);
  const initials = (me.company.name.replace(/[()]/g, '').split(/\s+/).find((w) => !['شركة', 'مصنع', 'مؤسسة'].includes(w)) || 'ه').replace(/^ال/, '')[0];
  return (
    <Me.Provider value={me}>
      <div className="shell">
        <aside className={'side' + (open ? ' open' : '')}>
          <div className="logo"><div><b>فيول آب</b><small>نقل وإدارة الوقود للشركات</small></div><img src="/brand/logo-mark.png" className="brand-logo" alt="فيول آب" /></div>
          <div className="org"><div className="av">{initials}</div><div><b>{me.company.name}</b><small>{{ client: 'شركة عميلة', carrier: 'شركة نقل', platform: 'إدارة المنصة' }[me.company.type]}</small></div></div>
          <nav>
            {(() => { const pp = path.split('?')[0]; const hit = nav.filter((x) => x.to && (x.to === '/' ? pp === '/' : pp === x.to.replace('/new', '') || pp.startsWith(x.to.replace('/new', '') + '/') || pp === x.to)).sort((x, y) => y.to.length - x.to.length)[0]; activeNav = hit?.to; return null; })()}
            {nav.map((it, i) => it.grp ? <div className="grp" key={i}>{it.grp}</div> : has(it.cap) && (!it.roles || (it.roles.includes(me.role) && !me.scope_branch_id && !me.scope_project_id)) && (
              <a key={it.to} href={it.to} className={'item' + (activeNav === it.to ? ' on' : '') + (it.soon ? ' soon' : '')}
                onClick={(e) => { e.preventDefault(); navigate(it.to); }}>
                <it.icon size={19} />{it.label}{it.soon && <span className="tag">نسخة الشركات</span>}
              </a>
            ))}
          </nav>
          <div className="foot">
            <PalettePicker />
            {me.company.type === 'client' && <button className="pill" onClick={() => navigate('/contracts')}><Crown size={17} /> العقود والباقات</button>}
            <a className="pill" href="mailto:support@fuelapp.demo"><Headset size={17} /> الدعم والمساعدة</a>
          </div>
          <div className="me">
            <div style={{ color: 'var(--ink)', fontWeight: 600 }}>{me.user.name}</div>
            <div>{me.role_ar}</div>
            {me.memberships.length > 1 && !me.support && (
              <select value={me.current_membership} onChange={(e) => switchTo(e.target.value)} aria-label="تبديل الشركة">
                {me.memberships.map((m) => <option key={m.id} value={m.id}>{m.company_name} — {m.role_ar}</option>)}
              </select>
            )}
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
          <div className="content"><Page {...params} key={path.split('?')[0]} /></div>
        </div>
      </div>
      {open && <div className="modal-bg" style={{ zIndex: 55, background: 'rgba(0,0,0,.3)' }} onClick={() => setOpen(false)} />}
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
  const iv = match('/invite/:token', path);
  if (iv) return <InviteAccept token={iv.token} />;
  if (me === undefined) return <Spinner />;
  if (!me) return <Login onDone={load} open={open} />;
  return <Shell me={me} reloadMe={load} openDemo={open} />;
}

createRoot(document.getElementById('root')).render(<><App /><Toaster /></>);
