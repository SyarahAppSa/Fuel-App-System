import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  UserPlus, Copy, PauseCircle, PlayCircle, Pencil, X, Wallet as WalletIcon, ArrowDownToLine, ArrowLeftRight, Landmark, CreditCard, ShieldCheck, Clock, Download,
  Building2, FileSpreadsheet, MapPin, CheckCircle2, AlertTriangle, Fuel, Receipt, Truck, Users, Link2, FileCheck2,
} from 'lucide-react';
import { api, useApi, navigate, liters, sar, n, dt, dOnly, today, fail, toast, auth, PRODUCTS } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert, Meter, Kpi } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';

const S = (h) => sar(h ?? 0);

/* ================================================================== */
/* الفريق والصلاحيات                                                     */
/* ================================================================== */
export function Team() {
  const me = useMe();
  const r = useApi('/team');
  const org = useApi(me.company.type === 'client' ? '/org' : null).data;
  const [inv, setInv] = useState(false);
  const [edit, setEdit] = useState(null);
  const [link, setLink] = useState(null);
  if (r.error) return <Empty>{r.error.message}</Empty>;
  if (!r.data) return <Spinner />;
  const { members, invites, roles } = r.data;
  const copy = (l) => { navigator.clipboard?.writeText(location.origin + l); toast('نُسخ رابط الدعوة'); };
  const suspend = async (m) => { const reason = prompt(`سبب إيقاف ${m.name}؟ سيخرج من كل الأجهزة فورًا.`); if (!reason) return; try { await api(`/team/${m.id}/suspend`, { method: 'POST', body: { reason } }); toast('أُوقف الحساب'); r.reload(); } catch (e) { fail(e); } };
  const reactivate = async (m) => { try { await api(`/team/${m.id}/reactivate`, { method: 'POST' }); toast('أُعيد تفعيل الحساب'); r.reload(); } catch (e) { fail(e); } };
  const revoke = async (i) => { try { await api(`/team/invites/${i.id}/revoke`, { method: 'POST' }); r.reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub="ادعُ موظفيك وحدد دور كل واحد ونطاقه: الشركة كلها، أو فرع، أو مشروع">الفريق والصلاحيات</Title>
      <div className="grid g4 mb">
        <Kpi icon={Users} label="أعضاء نشطون" value={members.filter((m) => m.active).length} />
        <Kpi icon={PauseCircle} tone={members.some((m) => !m.active) ? 'warn' : undefined} label="موقوفون" value={members.filter((m) => !m.active).length} />
        <Kpi icon={UserPlus} label="دعوات سارية" value={invites.length} />
        <Kpi icon={ShieldCheck} label="الأدوار المتاحة" value={roles.length} />
      </div>
      <div className="filters"><div className="grow" /><button className="btn primary" onClick={() => setInv(true)}><UserPlus size={16} /> دعوة موظف</button></div>
      <Card flush title="الأعضاء"><div className="tscroll"><table className="t">
        <thead><tr><th>الموظف</th><th>الدور</th><th>النطاق</th><th>الحالة</th><th>دعاه</th><th></th></tr></thead>
        <tbody>{members.map((m) => (
          <tr key={m.id} style={{ opacity: m.active ? 1 : 0.6 }}>
            <td><b>{m.name}</b>{m.is_me && <Chip tone="brand">أنت</Chip>}<div className="tiny muted" style={{ direction: 'ltr', textAlign: 'right' }}>{m.email}</div></td>
            <td><Chip>{m.role_ar}</Chip></td>
            <td className="small">{m.scope_ar}</td>
            <td>{m.active ? <Chip tone="good">نشط</Chip> : <><Chip tone="bad">موقوف</Chip><div className="tiny muted">{m.suspend_reason} · {dOnly(m.suspended_at)}</div></>}</td>
            <td className="small">{m.invited_by_name || '—'}</td>
            <td>{!m.is_me && <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              {m.active && <button className="btn sm ghost" title="تعديل الدور والنطاق" onClick={() => setEdit(m)}><Pencil size={15} /></button>}
              {m.active ? <button className="btn sm ghost" title="إيقاف" onClick={() => suspend(m)}><PauseCircle size={15} color="var(--bad)" /></button>
                : <button className="btn sm" onClick={() => reactivate(m)}><PlayCircle size={14} /> تفعيل</button>}</div>}</td>
          </tr>))}</tbody></table></div></Card>
      {invites.length > 0 && <Card className="mt" flush title="دعوات بانتظار القبول"><table className="t"><tbody>{invites.map((i) => (
        <tr key={i.id}><td><b>{i.name || i.email}</b><div className="tiny muted" style={{ direction: 'ltr', textAlign: 'right' }}>{i.email}</div></td><td><Chip>{i.role_ar}</Chip></td><td className="small">{i.scope_ar}</td>
          <td className="small">تنتهي {dOnly(i.expires_at)}</td><td><div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><button className="btn sm" onClick={() => copy(i.link)}><Copy size={14} /> نسخ الرابط</button><button className="btn sm ghost" onClick={() => revoke(i)}><X size={14} /></button></div></td></tr>))}</tbody></table></Card>}
      <Card className="mt" title="ماذا يرى كل دور؟">
        <div className="grid g3">{roles.map((ro) => <div key={ro.key} className="small"><b>{ro.label}</b><div className="tiny muted">{ro.caps.map((c) => CAP_AR[c]).filter(Boolean).join('، ')}</div></div>)}</div>
      </Card>
      {(inv || edit) && <MemberModal org={org} roles={roles} member={edit} onClose={() => { setInv(false); setEdit(null); }} onDone={(res) => { setInv(false); setEdit(null); r.reload(); if (res?.link) setLink(res); }} />}
      {link && <Modal title="الدعوة جاهزة" onClose={() => setLink(null)}><div className="stack">
        <Alert tone="good">أرسل هذا الرابط للموظف. صالح لمدة 7 أيام ويُستخدم مرة واحدة.{link.existing_user && ' لديه حساب مسبق: سيدخل بكلمة مروره الحالية.'}</Alert>
        <input className="input" readOnly value={location.origin + link.link} style={{ direction: 'ltr' }} onFocus={(e) => e.target.select()} />
        <button className="btn primary" onClick={() => copy(link.link)}><Copy size={15} /> نسخ الرابط</button></div></Modal>}
    </>
  );
}
const CAP_AR = { 'team.manage': 'إدارة الفريق', 'wallet.manage': 'المحفظة', 'org.manage': 'الهيكل', 'order.create': 'إنشاء الطلبات', 'order.view': 'عرض الطلبات', 'price.view': 'الأسعار', 'asset.view': 'المعدات', 'asset.manage': 'إدارة المعدات', 'nfc.manage': 'NFC', 'fueling.create': 'التزويد', 'fueling.view': 'سجل التزويد', 'inventory.view': 'المخزون', 'inventory.manage': 'إدارة المخزون', 'exception.decide': 'الموافقات', 'report.view': 'التقارير', 'finance.view': 'المالية', 'receipt.confirm': 'تأكيد الاستلام', 'doc.view': 'المستندات', 'carrier.dispatch': 'الإسناد', 'carrier.fleet': 'الأسطول', 'carrier.prices': 'الأسعار' };

function MemberModal({ org, roles, member, onClose, onDone }) {
  const [role, setRole] = useState(member?.role || roles[1]?.key || roles[0].key);
  const [branch, setBranch] = useState(member?.scope_branch_id || '');
  const [project, setProject] = useState(member?.scope_project_id || '');
  const admin = role.endsWith('_admin');
  const submit = async (e) => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
    const body = { ...b, role, scope_branch_id: admin ? '' : branch, scope_project_id: admin ? '' : project };
    try { const res = member ? await api('/team/' + member.id, { method: 'PUT', body }) : await api('/team/invite', { method: 'POST', body }); toast(member ? 'حُدّثت الصلاحيات — تسري فورًا' : 'أُنشئت الدعوة'); onDone(res); } catch (err) { fail(err); }
  };
  const projects = (org?.projects || []).filter((p) => !branch || p.branch_id === branch);
  return <Modal title={member ? `صلاحيات ${member.name}` : 'دعوة موظف'} onClose={onClose}><form className="stack" onSubmit={submit}>
    {!member && <div className="grid g2"><Field label="البريد"><input name="email" type="email" className="input" required style={{ direction: 'ltr' }} /></Field><Field label="الاسم"><input name="name" className="input" /></Field></div>}
    <Field label="الدور"><select className="input" value={role} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></Field>
    {org && !admin && <div className="grid g2">
      <Field label="الفرع" hint="فارغ = كل الشركة"><select className="input" value={branch} onChange={(e) => { setBranch(e.target.value); setProject(''); }}><option value="">كل الشركة</option>{org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
      <Field label="المشروع" hint="يقيّد النطاق بمشروع واحد"><select className="input" value={project} onChange={(e) => setProject(e.target.value)}><option value="">{branch ? 'كل مشاريع الفرع' : 'كل المشاريع'}</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select></Field></div>}
    {admin && <Alert tone="info">مدير الحساب نطاقه الشركة كلها، ويملك إدارة الفريق والمحفظة.</Alert>}
    <div className="small muted">الصلاحيات: {roles.find((r) => r.key === role)?.caps.map((c) => CAP_AR[c]).filter(Boolean).join('، ')}</div>
    <button className="btn primary">{member ? 'حفظ' : 'إنشاء رابط الدعوة'}</button></form></Modal>;
}

/** صفحة قبول الدعوة (عامة) */
export function InviteAccept({ token }) {
  const r = useApi('/public/invite/' + token);
  const [busy, setBusy] = useState(false);
  const accept = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const res = await api(`/public/invite/${token}/accept`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); auth.token = res.token; location.href = '/'; } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="card" style={{ padding: 24, width: '100%', maxWidth: 440 }}>
        <h2 style={{ marginBottom: 6 }}>دعوة للانضمام إلى فيول آب</h2>
        {r.error ? <Alert tone="bad">{r.error.message}</Alert> : !r.data ? <Spinner /> : <form className="stack" onSubmit={accept}>
          <div className="small">دعتك <b>{r.data.company_name}</b> بدور <Chip>{r.data.role_ar}</Chip> — {r.data.scope_ar}</div>
          <div className="tiny muted" style={{ direction: 'ltr', textAlign: 'right' }}>{r.data.email}</div>
          {r.data.existing_user ? <Field label="كلمة مرور حسابك الحالي"><input name="password" type="password" className="input" required /></Field> : <>
            <Field label="الاسم الكامل"><input name="name" className="input" required defaultValue={r.data.name || ''} /></Field>
            <Field label="الجوال"><input name="phone" className="input" /></Field>
            <Field label="كلمة المرور" hint="8 أحرف على الأقل"><input name="password" type="password" minLength={8} className="input" required /></Field></>}
          <button className="btn primary lg" disabled={busy}>قبول الدعوة والدخول</button>
          <div className="tiny muted">تنتهي الدعوة {dOnly(r.data.expires_at)}</div></form>}
      </div>
    </div>
  );
}

/* ================================================================== */
/* المحفظة والدفع الآجل وتفويض أرامكو                                    */
/* ================================================================== */
export function WalletPage() {
  const me = useMe();
  const r = useApi('/wallet');
  const org = useApi('/org').data;
  const lk = useApi('/lookups').data;
  const [modal, setModal] = useState(null);
  const [caps, setCaps] = useState(null);
  if (r.error) return <Empty>{r.error.message}</Empty>;
  if (!r.data) return <Spinner />;
  const { wallet: w, credit: c, authorizations: auths } = r.data;
  const manage = can(me, 'wallet.manage') && !me.scope_branch_id;
  const post = (path, msg) => async (e) => { e.preventDefault(); try { await api(path, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(msg); setModal(null); r.reload(); } catch (err) { fail(err); } };
  const saveCaps = async () => { try { await api('/credit/caps', { method: 'PUT', body: { caps: Object.entries(caps).map(([branch_id, cap_sar]) => ({ branch_id, cap_sar })) } }); toast('حُفظت سقوف الفروع'); setCaps(null); r.reload(); } catch (e) { fail(e); } };
  const wallets = [w.main, ...w.branches].filter(Boolean);
  const auth = auths.find((a) => a.status === 'approved' && !a.expired);
  return (
    <>
      <Title sub="رصيد الشركة وتوزيعه على الفروع، والحد الآجل المعتمد من فيول آب، وتفويض الحجز لدى أرامكو">المحفظة والدفع الآجل</Title>
      <div className="grid g4 mb">
        <Kpi icon={WalletIcon} label="رصيد المحافظ" value={S(w.totals.balance_halalas)} unit="ر.س" />
        <Kpi icon={Clock} tone="warn" label="محجوز لطلبات مفتوحة" value={S(w.totals.reserved_halalas)} unit="ر.س" />
        <Kpi icon={CheckCircle2} tone="good" label="المتاح للطلب" value={S(w.totals.available_halalas)} unit="ر.س" />
        <Kpi icon={CreditCard} tone={c.status === 'active' ? 'brand' : undefined} label="المتاح من الآجل" value={c.status === 'active' ? S(c.available_halalas) : '—'} unit={c.status === 'active' ? 'ر.س' : ''} foot={c.status === 'active' ? `من حد ${S(c.limit_halalas)} · سداد ${c.terms_days} يومًا` : 'لا يوجد حد آجل'} />
      </div>
      {manage && <div className="filters"><div className="grow" />
        <button className="btn primary" onClick={() => setModal('topup')}><ArrowDownToLine size={15} /> شحن المحفظة</button>
        <button className="btn" onClick={() => setModal('allocate')}><ArrowLeftRight size={15} /> توزيع / استرجاع</button>
        <button className="btn" onClick={() => setModal('withdraw')}><Landmark size={15} /> سحب غير المحجوز</button></div>}
      <div className="grid g3">{wallets.map((x) => (
        <div key={x.branch_id || 'main'} className="card" style={{ padding: 16 }}>
          <div className="row"><WalletIcon size={17} color="var(--brand)" /><b className="grow">{x.name}</b>{!x.branch_id && <Chip tone="brand">الرئيسية</Chip>}</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 8 }}><span className="num">{S(x.available_halalas)}</span> <small className="muted" style={{ fontSize: 12 }}>ر.س متاح</small></div>
          <div className="small muted">الرصيد {S(x.balance_halalas)} · محجوز {S(x.reserved_halalas)}</div>
          <Meter value={x.reserved_halalas} max={Math.max(1, x.balance_halalas)} tone="warn" />
        </div>))}</div>

      <Card className="mt" title="الدفع الآجل" icon={<CreditCard size={17} color="var(--brand)" />} actions={c.status === 'active' && manage && !caps && <button className="btn sm" onClick={() => setCaps(Object.fromEntries(c.branches.map((b) => [b.branch_id, b.cap_halalas == null ? '' : b.cap_halalas / 100])))}><Pencil size={14} /> سقوف الفروع</button>}>
        {c.status === 'none' ? <Alert tone="info">لا يوجد حد آجل لشركتك. تحدده مالية فيول آب بعد دراسة الطلب.</Alert> : <>
          {c.status === 'suspended' && <Alert tone="bad">الحد الآجل موقوف من مالية فيول آب.</Alert>}
          <div className="funnel">{[['الحد المعتمد', c.limit_halalas], ['المستخدم (فواتير غير مسددة)', c.used_halalas], ['المحجوز لطلبات مفتوحة', c.reserved_halalas], ['المتاح', c.available_halalas], ['متأخر السداد', c.overdue_halalas]].map(([l, v]) => (
            <div key={l} className="funnel-step"><div className="tiny muted">{l}</div><b className="num" style={{ fontSize: 18, color: l === 'متأخر السداد' && v ? 'var(--bad)' : undefined }}>{S(v)}</b><span className="tiny muted">ر.س</span></div>))}</div>
          <div className="tiny muted mt">السداد خلال {c.terms_days} يومًا من الفاتورة · اعتمده {c.account?.approved_by_name} {c.account?.approved_at && dOnly(c.account.approved_at)}</div>
          <div className="tscroll mt"><table className="t"><thead><tr><th>الفرع</th><th>السقف</th><th>المستخدم</th><th>المحجوز</th><th>المتاح</th></tr></thead>
            <tbody>{c.branches.map((b) => <tr key={b.branch_id}><td><b>{b.name}</b></td>
              <td className="num">{caps ? <input className="input" type="number" style={{ maxWidth: 140 }} value={caps[b.branch_id]} onChange={(e) => setCaps({ ...caps, [b.branch_id]: e.target.value })} /> : b.cap_halalas == null ? <span className="muted small">بلا سقف (ضمن حد الشركة)</span> : S(b.cap_halalas)}</td>
              <td className="num">{S(b.used_halalas)}</td><td className="num">{S(b.reserved_halalas)}</td><td className="num"><b>{b.available_halalas == null ? '—' : S(b.available_halalas)}</b></td></tr>)}</tbody></table></div>
          {caps && <div className="row mt"><span className="small grow">المجموع <b className="num">{n(Object.values(caps).reduce((a, v) => a + Number(v || 0), 0))}</b> من حد {S(c.limit_halalas)} ر.س</span><button className="btn" onClick={() => setCaps(null)}>إلغاء</button><button className="btn primary" onClick={saveCaps}>حفظ السقوف</button></div>}
        </>}
      </Card>

      <Card className="mt" title="تفويض الحجز لدى أرامكو" icon={<FileCheck2 size={17} color="var(--brand)" />} actions={can(me, 'team.manage') && <button className="btn sm" onClick={() => setModal('auth')}>تقديم تفويض</button>}>
        {auth ? <Alert tone="good">تفويض ساري برقم عميل <b className="num">{auth.aramco_customer_no}</b> باسم {auth.authorized_name} حتى {auth.valid_until}{auth.branches ? ` · يشمل: ${auth.branches.split(',').map((b) => org?.branches.find((x) => x.id === b)?.name || b).join('، ')}` : ' · كل الفروع'}. طلباتك الآجلة بلا مستند يحجزها فريق عمليات فيول آب.</Alert>
          : <Alert tone="warn">لا يوجد تفويض ساري: في الطلب الآجل بلا مستند، تحجز من حسابك لدى أرامكو ثم ترفع المرجع في صفحة الرحلة.</Alert>}
        {auths.length > 0 && <table className="t mt"><tbody>{auths.map((a) => <tr key={a.id}><td className="num">{a.aramco_customer_no}</td><td>{a.authorized_name}</td><td className="small">حتى {a.valid_until}</td><td><Chip tone={{ approved: a.expired ? 'warn' : 'good', pending: 'warn', rejected: 'bad', revoked: 'bad' }[a.status]}>{a.expired && a.status === 'approved' ? 'منتهٍ' : { approved: 'معتمد', pending: 'قيد المراجعة', rejected: 'مرفوض', revoked: 'ملغى' }[a.status]}</Chip>{a.review_note && <div className="tiny muted">{a.review_note}</div>}</td></tr>)}</tbody></table>}
        <div className="tiny muted mt">لا نطلب كلمة مرور بوابة أرامكو ولا رموز التحقق؛ تبقى لدى صاحب الحساب. التفويض خطاب رسمي يحدد المفوَّض والفروع والنقاط المشمولة، ويُراجع مع أرامكو قبل التفعيل.</div>
      </Card>

      <Card className="mt" flush title="حركات المحافظ">{w.ledger.length ? <div className="tscroll"><table className="t">
        <thead><tr><th>التاريخ</th><th>المحفظة</th><th>البيان</th><th>المبلغ</th><th>بواسطة</th></tr></thead>
        <tbody>{w.ledger.map((l) => <tr key={l.id}><td className="small">{dt(l.created_at)}</td><td>{l.branch_name || 'الرئيسية'}</td><td className="small">{l.note}</td>
          <td className="num"><b style={{ color: l.amount_halalas < 0 ? 'var(--bad)' : 'var(--good)' }}>{l.amount_halalas < 0 ? '−' : '+'}{S(Math.abs(l.amount_halalas))}</b></td><td className="small">{l.by_name || 'النظام'}</td></tr>)}</tbody></table></div> : <Empty>لا توجد حركات</Empty>}</Card>
      {w.topups.length > 0 && <Card className="mt" flush title="طلبات الشحن"><table className="t"><tbody>{w.topups.map((t) => <tr key={t.id}><td className="num"><b>{t.number}</b></td><td className="num">{S(t.amount_halalas)} ر.س</td><td className="small">{t.bank_ref}</td><td className="small">{dt(t.created_at)}</td><td><Chip tone={{ pending: 'warn', approved: 'good', rejected: 'bad' }[t.status]}>{{ pending: 'بانتظار مطابقة التحويل', approved: 'أُضيف للمحفظة', rejected: 'مرفوض' }[t.status]}</Chip></td></tr>)}</tbody></table></Card>}

      {modal === 'topup' && <Modal title="شحن المحفظة الرئيسية" onClose={() => setModal(null)}><form className="stack" onSubmit={post('/wallet/topups', 'أُرسل طلب الشحن — يُضاف بعد مطابقة التحويل')}>
        <Alert tone="info">حوّل المبلغ إلى حساب فيول آب البنكي ثم أدخل مرجع التحويل. تطابقه مالية فيول آب وتضيفه للمحفظة.</Alert>
        <div className="grid g2"><Field label="المبلغ (ر.س)"><input name="amount_sar" type="number" step="0.01" className="input" required /></Field><Field label="مرجع التحويل البنكي"><input name="bank_ref" className="input" required /></Field></div>
        <button className="btn primary">إرسال</button></form></Modal>}
      {modal === 'allocate' && <Modal title="توزيع الرصيد على الفروع" onClose={() => setModal(null)}><form className="stack" onSubmit={post('/wallet/allocate', 'تم')}>
        <div className="grid g3"><Field label="العملية"><select name="direction" className="input"><option value="allocate">من الرئيسية إلى الفرع</option><option value="return">استرجاع من الفرع للرئيسية</option></select></Field>
          <Field label="الفرع"><select name="branch_id" className="input" required>{w.branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.name} (متاح {S(b.available_halalas)})</option>)}</select></Field>
          <Field label="المبلغ (ر.س)"><input name="amount_sar" type="number" step="0.01" className="input" required /></Field></div>
        <div className="small muted">المتاح في الرئيسية {S(w.main?.available_halalas)} ر.س. لا يمكن استرجاع المبالغ المحجوزة لطلبات مفتوحة.</div>
        <button className="btn primary">تنفيذ</button></form></Modal>}
      {modal === 'withdraw' && <Modal title="سحب الرصيد غير المحجوز" onClose={() => setModal(null)}><form className="stack" onSubmit={post('/wallet/withdraw', 'سُجّل طلب السحب')}>
        <div className="grid g2"><Field label="المبلغ (ر.س)" hint={`المتاح ${S(w.main?.available_halalas)} ر.س`}><input name="amount_sar" type="number" step="0.01" className="input" required /></Field><Field label="الآيبان"><input name="iban" className="input" placeholder="SA0000000000000000000000" style={{ direction: 'ltr' }} required /></Field></div>
        <button className="btn primary">سحب</button></form></Modal>}
      {modal === 'auth' && <Modal title="تفويض الحجز لدى أرامكو" onClose={() => setModal(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const fd = new FormData(e.target); const b = Object.fromEntries(fd); b.branches = fd.getAll('branches'); b.loading_points = fd.getAll('loading_points');
          try { await api('/aramco/authorizations', { method: 'POST', body: b }); toast('أُرسل التفويض للمراجعة'); setModal(null); r.reload(); } catch (err) { fail(err); } }}>
        <div className="grid g3"><Field label="رقم العميل لدى أرامكو"><input name="aramco_customer_no" className="input" required /></Field><Field label="اسم المفوِّض"><input name="authorized_name" className="input" required /></Field><Field label="ساري حتى"><input name="valid_until" type="date" min={today(1)} className="input" required /></Field></div>
        <Field label="الفروع المشمولة (لا شيء = كل الفروع)"><div className="row">{org?.branches.map((b) => <label key={b.id} className="row small"><input type="checkbox" name="branches" value={b.id} /> {b.name}</label>)}</div></Field>
        <Field label="نقاط التحميل المشمولة (لا شيء = كل المؤهلة)"><div className="row">{lk?.loading_points.map((l) => <label key={l.id} className="row small"><input type="checkbox" name="loading_points" value={l.id} /> {l.name}</label>)}</div></Field>
        <Alert tone="warn">لا تُدخل كلمة مرور أرامكو أو رموز التحقق هنا.</Alert>
        <button className="btn primary">إرسال للمراجعة</button></form></Modal>}
    </>
  );
}

/* ================================================================== */
/* خريطة نقاط تحميل أرامكو                                               */
/* ================================================================== */
export function LoadingMap({ value, product, onPick }) {
  const r = useApi('/loading-map');
  const el = useRef(null), map = useRef(null), layer = useRef(null);
  const points = r.data || [];
  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView([24.2, 44.5], 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 12, attribution: '© OpenStreetMap' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    for (const p of points.filter((x) => x.lat)) {
      const ok = p.eligible && p.eligible_products.includes(product);
      const sel = p.id === value;
      const m = L.circleMarker([p.lat, p.lng], { radius: sel ? 13 : 9, weight: sel ? 4 : 2, color: sel ? '#000098' : ok ? '#1baf7a' : '#9aa0b4', fillColor: sel ? '#2a3fe0' : ok ? '#1baf7a' : '#c9ccd8', fillOpacity: 0.85 });
      m.bindTooltip(`${p.name}${ok ? '' : p.eligible ? ' — الوقود غير مؤهل' : ' — غير مؤهلة لحسابك'}`, { direction: 'top' });
      if (ok) m.on('click', () => onPick(p));
      m.addTo(layer.current);
    }
  }, [points, value, product]);
  const ok = points.filter((p) => p.eligible && p.eligible_products.includes(product));
  return (
    <div className="lp-map">
      <div ref={el} className="lp-canvas" />
      <div className="lp-list">
        <div className="tiny muted" style={{ marginBottom: 6 }}>النقاط المؤهلة لحسابك ({PRODUCTS[product]})</div>
        {!r.data ? <Spinner /> : ok.length ? ok.map((p) => (
          <button type="button" key={p.id} className={'lp-item' + (p.id === value ? ' on' : '')} onClick={() => onPick(p)}>
            <MapPin size={15} /><span className="grow"><b className="small">{p.name}</b><div className="tiny muted">{p.code} · {p.hours} · {p.eligible_products.map((x) => PRODUCTS[x]).join('، ')}</div></span>{p.id === value && <CheckCircle2 size={16} />}
          </button>)) : <Alert tone="warn">لا توجد نقطة مؤهلة لهذا الوقود في حسابك.</Alert>}
        <div className="tiny muted" style={{ marginTop: 8 }}><span className="dotk ok" /> مؤهلة <span className="dotk no" /> غير مؤهلة لحسابك · المواقع على الخريطة تقريبية</div>
      </div>
    </div>
  );
}

/* ================================================================== */
/* اختيار طريقة الدفع في ملخص الطلب                                       */
/* ================================================================== */
export function PaymentPicker({ projectId, total, value, onChange, hasDoc }) {
  const r = useApi(`/payment-options?${new URLSearchParams({ project_id: projectId || '', total_halalas: total || '' })}`, [projectId, total]);
  const o = r.data;
  useEffect(() => { if (o && !value) onChange(o.wallet.enough ? 'wallet' : 'invoice'); }, [o]);
  if (!o) return <Spinner />;
  const opts = [
    ['wallet', WalletIcon, `محفظة ${o.branch_name}`, `المتاح ${S(o.wallet.available_halalas)} ر.س`, o.wallet.enough],
    ['credit', CreditCard, 'الدفع الآجل', o.credit.enabled ? `المتاح ${S(o.credit.available_halalas)} ر.س · سداد ${o.credit.terms_days} يومًا` : 'لا يوجد حد آجل', o.credit.enough],
    ['invoice', Receipt, 'فاتورة عند التسليم', 'تستحق خلال 30 يومًا', true],
  ];
  return (
    <div className="stack" style={{ gap: 8 }}>
      {opts.map(([k, I, l, d, okk]) => (
        <label key={k} className={'pay-opt' + (value === k ? ' on' : '') + (!okk ? ' off' : '')}>
          <input type="radio" name="pay" checked={value === k} disabled={!okk} onChange={() => onChange(k)} /><I size={18} />
          <span className="grow"><b className="small">{l}</b><div className="tiny muted">{d}{!okk && k !== 'invoice' && ' — لا يكفي لهذا الطلب'}</div></span>
        </label>))}
      {value === 'credit' && !hasDoc && <Alert tone="info">طلب آجل بلا مستند أرامكو: {o.credit.booking_by_ops ? 'يحجزه فريق عمليات فيول آب بتفويضك المعتمد، ثم يُرسل للناقل جاهزًا للتحميل.' : 'لا يوجد تفويض يغطي هذا الفرع، فتحجز من حسابك لدى أرامكو وترفع المرجع في صفحة الرحلة قبل التحميل.'}</Alert>}
    </div>
  );
}

/* ================================================================== */
/* حالة حجز أرامكو في صفحة الرحلة                                         */
/* ================================================================== */
export function BookingPanel({ trip, onDone }) {
  const me = useMe();
  const st = trip.aramco_booking_status;
  if (!st || st === 'not_required') return null;
  const save = async (e) => { e.preventDefault(); try { await api(`/orders/${trip.order_id}/aramco-booking`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('سُجّل مرجع الحجز'); onDone(); } catch (err) { fail(err); } };
  return (
    <div className="mb"><Alert tone={st === 'booked' ? 'good' : 'warn'}>
      <div className="row"><FileCheck2 size={16} /><b className="grow">حجز أرامكو: {{ booked: 'محجوز', pending_ops: 'بانتظار حجز فريق عمليات فيول آب', client_booking: 'مطلوب منك الحجز ورفع المرجع' }[st]}</b>
        {trip.aramco_booking_ref && <span className="num">المرجع {trip.aramco_booking_ref}</span>}</div>
      {trip.aramco_booking_note && <div className="small" style={{ marginTop: 4 }}>{trip.aramco_booking_note}</div>}
      {st !== 'booked' && <div className="small" style={{ marginTop: 4 }}>لا يبدأ السائق التوجه للتحميل قبل الحجز.</div>}
      {st === 'client_booking' && me.company.type === 'client' && can(me, 'order.create') && <form className="row mt" onSubmit={save}><input name="ref" className="input" placeholder="مرجع الحجز لدى أرامكو" required style={{ maxWidth: 260 }} /><button className="btn primary sm">حفظ المرجع</button></form>}
    </Alert></div>
  );
}

/* ================================================================== */
/* التقرير الموحد                                                        */
/* ================================================================== */
export function UnifiedReport() {
  const me = useMe();
  const org = useApi('/org').data;
  const [f, setF] = useState({ from: today(-30), to: today(), branch_id: '', project_id: '' });
  const [tab, setTab] = useState('orders');
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const r = useApi('/reports/unified?' + qs, [qs]);
  const d = r.data;
  const TABS = [['orders', 'الطلبات'], ['trips', 'الرحلات'], ['bookings', 'حجوزات أرامكو'], ...(d?.can_money ? [['ledger', 'حركات المحافظ'], ['dues', 'الاستحقاقات']] : [])];
  return (
    <>
      <Title sub="الطلبات والرحلات والحجوزات وحركات المحافظ والاستحقاقات في ملف Excel واحد، بنفس الأرقام المعروضة">التقرير الموحد</Title>
      <div className="filters">
        <Field label="من"><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="إلى"><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        {!me.scope_branch_id && <Field label="الفرع"><select className="input" value={f.branch_id} onChange={(e) => setF({ ...f, branch_id: e.target.value, project_id: '' })}><option value="">كل الفروع</option>{org?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
        <Field label="المشروع"><select className="input" value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">كل المشاريع</option>{org?.projects.filter((p) => !f.branch_id || p.branch_id === f.branch_id).map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select></Field>
        <div className="grow" /><a className="btn primary" href={`/api/reports/unified?${qs}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> تنزيل Excel</a>
      </div>
      {!d ? <Spinner /> : <>
        <div className="grid g4 mb">
          <Kpi icon={Fuel} label="الطلبات" value={d.summary.orders} foot={`${liters(d.summary.ordered_ml)} لتر`} />
          <Kpi icon={Truck} label="الرحلات" value={d.summary.trips} foot={`${liters(d.summary.delivered_ml)} لتر مسلّمة`} />
          <Kpi icon={FileCheck2} tone={d.summary.pending_bookings ? 'warn' : undefined} label="حجوزات أرامكو" value={d.summary.bookings} foot={`${d.summary.pending_bookings} بانتظار التنفيذ`} />
          {d.can_money ? <Kpi icon={Receipt} label="المتبقي من الاستحقاقات" value={S(d.summary.dues_outstanding_halalas)} unit="ر.س" foot={`من ${S(d.summary.dues_total_halalas)}`} /> : <Kpi icon={Receipt} label="المالية" value="—" foot="خارج صلاحيتك" />}
        </div>
        <div className="tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} ({(d[k] || []).length})</button>)}</div>
        <Card flush><div className="tscroll"><table className="t">{{
          orders: <><thead><tr><th>الطلب</th><th>التاريخ</th><th>الفرع / المشروع</th><th>الكمية</th><th>الناقل</th><th>الدفع</th><th>أرامكو</th>{d.show_price && <th>الإجمالي</th>}<th>الحالة</th></tr></thead>
            <tbody>{d.orders.map((o) => <tr key={o.id}><td className="num"><b>{o.number}</b></td><td className="small">{dOnly(o.created_at)}</td><td className="small">{o.branch_name || '—'} · {o.project_code}</td><td className="num">{liters(o.quantity_ml)}</td><td className="small">{o.carrier_name}</td><td><Chip>{o.payment_ar}</Chip></td><td className="small">{o.booking_ar}</td>{d.show_price && <td className="num">{S(o.total_halalas)}</td>}<td className="small">{o.status_ar}</td></tr>)}</tbody></>,
          trips: <><thead><tr><th>الرحلة</th><th>الطلب</th><th>الناقل / الصهريج</th><th>المطلوب</th><th>المسلّم</th><th>المستلم</th><th>الحالة</th></tr></thead>
            <tbody>{d.trips.map((t) => <tr key={t.number}><td className="num"><b>{t.number}</b></td><td className="num small">{t.order_number}</td><td className="small">{t.carrier_name} · {t.plate || '—'}</td><td className="num">{liters(t.requested_ml)}</td><td className="num">{liters(t.delivered_ml)}</td><td className="small">{t.receiver_ack}</td><td className="small">{t.status_ar}</td></tr>)}</tbody></>,
          bookings: <><thead><tr><th>الطلب</th><th>نقطة التحميل</th><th>الكمية</th><th>الحالة</th><th>الحاجز</th><th>المرجع</th></tr></thead>
            <tbody>{d.bookings.map((b) => <tr key={b.number}><td className="num"><b>{b.number}</b></td><td className="small">{b.loading_point_name}</td><td className="num">{liters(b.quantity_ml)}</td><td><Chip tone={b.booking_ar.startsWith('بانتظار') ? 'warn' : 'good'}>{b.booking_ar}</Chip></td><td className="small">{b.by_ar}</td><td className="num small">{b.ref}</td></tr>)}</tbody></>,
          ledger: <><thead><tr><th>التاريخ</th><th>المحفظة</th><th>النوع</th><th>البيان</th><th>المبلغ</th></tr></thead>
            <tbody>{d.ledger.map((l) => <tr key={l.id}><td className="small">{dt(l.created_at)}</td><td>{l.wallet_name}</td><td><Chip>{l.kind_ar}</Chip></td><td className="small">{l.note}</td><td className="num" style={{ color: l.amount_halalas < 0 ? 'var(--bad)' : 'var(--good)' }}>{S(l.amount_halalas)}</td></tr>)}</tbody></>,
          dues: <><thead><tr><th>الفاتورة</th><th>الفرع / المشروع</th><th>الدفع</th><th>الاستحقاق</th><th>الإجمالي</th><th>المتبقي</th><th>الحالة</th></tr></thead>
            <tbody>{d.dues.map((i) => <tr key={i.number}><td className="num"><b>{i.number}</b><div className="tiny muted">{i.order_number}</div></td><td className="small">{i.branch_name || '—'} · {i.project_code}</td><td><Chip>{i.payment_ar}</Chip></td><td className="small">{dOnly(i.due_at)}</td><td className="num">{S(i.total_halalas)}</td><td className="num">{S(i.outstanding_halalas)}</td><td><Chip tone={i.status_ar === 'مسددة' ? 'good' : i.status_ar === 'متأخرة' ? 'bad' : 'warn'}>{i.status_ar}</Chip></td></tr>)}</tbody></>,
        }[tab]}</table></div>{!(d[tab] || []).length && <Empty>لا توجد بيانات في هذه الفترة</Empty>}</Card>
        <div className="tiny muted mt">المعاينة تعرض أول 200 صف لكل قسم؛ ملف Excel يحتوي كل الصفوف بنفس الفلاتر.</div>
      </>}
    </>
  );
}

/* ================================================================== */
/* إدارة فيول آب: المدفوعات والحدود والتفويضات وطابور حجوزات أرامكو        */
/* ================================================================== */
export function AdminPayments() {
  const me = useMe();
  const [st, setSt] = useState('pending_ops');
  const r = useApi('/admin/payments?status=' + st, [st]);
  const [credit, setCredit] = useState(null);
  if (!r.data) return <Spinner />;
  const d = r.data;
  const act = async (path, body, msg) => { try { await api(path, { method: 'POST', body }); toast(msg); r.reload(); } catch (e) { fail(e); } };
  const book = (o) => { const ref = prompt(`مرجع الحجز لدى أرامكو للطلب ${o.number}`); if (ref) act(`/orders/${o.id}/aramco-booking`, { ref }, 'سُجّل الحجز وأُبلغ العميل والناقل'); };
  const failBook = (o) => { const note = prompt('سبب تعذّر الحجز بالنيابة (يُحوَّل الحجز للعميل)'); if (note) act(`/orders/${o.id}/aramco-booking`, { failed: true, note }, 'حُوّل الحجز للعميل'); };
  return (
    <>
      <Title sub="حجوزات أرامكو بالنيابة، اعتماد التفويضات، مطابقة شحن المحافظ، والحدود الآجلة">المدفوعات والحجوزات</Title>
      <Card title="طابور حجوزات أرامكو" flush actions={<div className="row" style={{ gap: 4 }}>{[['pending_ops', 'بانتظار العمليات'], ['client_booking', 'لدى العميل'], ['booked', 'محجوزة'], ['all', 'الكل']].map(([k, l]) => <button key={k} className={'btn sm ' + (st === k ? 'primary' : '')} onClick={() => setSt(k)}>{l}</button>)}</div>}>
        {d.bookings.length ? <div className="tscroll"><table className="t">
          <thead><tr><th>الطلب</th><th>العميل / الفرع</th><th>رقم العميل لدى أرامكو</th><th>نقطة التحميل</th><th>الوقود والكمية</th><th>الموعد</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{d.bookings.map((o) => <tr key={o.id}><td className="num"><b>{o.number}</b></td><td className="small">{o.client_name}<div className="tiny muted">{o.branch_name || 'الرئيسية'}</div></td><td className="num">{o.aramco_customer_no || '—'}</td>
            <td className="small">{o.loading_point_name} ({o.loading_point_code})</td><td className="small">{PRODUCTS[o.product]} · {liters(o.quantity_ml)} لتر</td><td className="small">{o.requested_date}</td>
            <td><Chip tone={o.aramco_booking_status === 'booked' ? 'good' : 'warn'}>{o.booking_ar}</Chip>{o.aramco_booking_ref && <div className="tiny num">{o.aramco_booking_ref}</div>}{o.aramco_booking_note && <div className="tiny muted">{o.aramco_booking_note}</div>}</td>
            <td>{o.aramco_booking_status === 'pending_ops' && can(me, 'platform.manage') && <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><button className="btn sm primary" onClick={() => book(o)}>تسجيل الحجز</button><button className="btn sm" onClick={() => failBook(o)}>تعذّر</button></div>}</td></tr>)}</tbody></table></div> : <Empty>لا توجد حجوزات في هذه الحالة</Empty>}
      </Card>
      <div className="grid g2 mt">
        <Card title="طلبات شحن المحافظ" flush>{d.topups.length ? <table className="t"><tbody>{d.topups.map((t) => <tr key={t.id}><td><b className="num">{t.number}</b><div className="tiny muted">{t.company_name}</div></td><td className="num">{S(t.amount_halalas)} ر.س<div className="tiny muted">{t.bank_ref}</div></td>
          <td>{t.status === 'pending' ? (can(me, 'platform.finance') ? <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><button className="btn sm primary" onClick={() => act(`/admin/topups/${t.id}/approve`, {}, 'أُضيف للمحفظة')}>مطابق</button><button className="btn sm" onClick={() => { const note = prompt('سبب الرفض'); if (note) act(`/admin/topups/${t.id}/reject`, { note }, 'رُفض'); }}>رفض</button></div> : <Chip tone="warn">بانتظار المالية</Chip>) : <Chip tone={t.status === 'approved' ? 'good' : 'bad'}>{t.status === 'approved' ? 'معتمد' : 'مرفوض'}</Chip>}</td></tr>)}</tbody></table> : <Empty>لا توجد طلبات</Empty>}</Card>
        <Card title="تفويضات أرامكو" flush>{d.authorizations.length ? <table className="t"><tbody>{d.authorizations.map((a) => <tr key={a.id}><td><b>{a.company_name}</b><div className="tiny muted num">{a.aramco_customer_no} · {a.authorized_name}</div></td><td className="small">حتى {a.valid_until}</td>
          <td>{a.status === 'pending' && can(me, 'platform.manage') ? <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><button className="btn sm primary" onClick={() => act(`/admin/aramco-authorizations/${a.id}/approve`, {}, 'اعتُمد التفويض')}>اعتماد</button><button className="btn sm" onClick={() => { const note = prompt('سبب الرفض'); if (note) act(`/admin/aramco-authorizations/${a.id}/reject`, { note }, 'رُفض'); }}>رفض</button></div>
            : <Chip tone={{ approved: 'good', pending: 'warn', rejected: 'bad', revoked: 'bad' }[a.status]}>{{ approved: a.expired ? 'منتهٍ' : 'معتمد', pending: 'قيد المراجعة', rejected: 'مرفوض', revoked: 'ملغى' }[a.status]}</Chip>}</td></tr>)}</tbody></table> : <Empty>لا توجد تفويضات</Empty>}</Card>
      </div>
      <Card className="mt" title="الحدود الآجلة للعملاء" flush><div className="tscroll"><table className="t">
        <thead><tr><th>العميل</th><th>الحد</th><th>أيام السداد</th><th>المستخدم</th><th>المحجوز</th><th>المتاح</th><th>متأخر</th><th>الحالة</th><th></th></tr></thead>
        <tbody>{d.credit.map((c) => <tr key={c.company_id}><td><b>{c.name}</b></td><td className="num">{c.status === 'none' ? '—' : S(c.limit_halalas)}</td><td>{c.terms_days || '—'}</td><td className="num">{S(c.used_halalas)}</td><td className="num">{S(c.reserved_halalas)}</td><td className="num"><b>{c.status === 'none' ? '—' : S(c.available_halalas)}</b></td>
          <td className="num" style={{ color: c.overdue_halalas ? 'var(--bad)' : undefined }}>{S(c.overdue_halalas)}</td><td><Chip tone={{ active: 'good', suspended: 'bad', none: '' }[c.status]}>{{ active: 'نشط', suspended: 'موقوف', none: 'لا يوجد' }[c.status]}</Chip></td>
          <td>{can(me, 'platform.finance') && <button className="btn sm" onClick={() => setCredit(c)}><Pencil size={14} /> الحد</button>}</td></tr>)}</tbody></table></div></Card>
      {credit && <Modal title={`الحد الآجل — ${credit.name}`} onClose={() => setCredit(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); try { await api(`/admin/companies/${credit.company_id}/credit`, { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('حُفظ الحد'); setCredit(null); r.reload(); } catch (err) { fail(err); } }}>
        <div className="grid g3"><Field label="الحد (ر.س)"><input name="limit_sar" type="number" className="input" required defaultValue={credit.limit_halalas ? credit.limit_halalas / 100 : ''} /></Field>
          <Field label="أيام السداد"><input name="terms_days" type="number" min="1" max="180" className="input" required defaultValue={credit.terms_days || 30} /></Field>
          <Field label="الحالة"><select name="status" className="input" defaultValue={credit.status === 'suspended' ? 'suspended' : 'active'}><option value="active">نشط</option><option value="suspended">موقوف</option></select></Field></div>
        <Field label="ملاحظة"><input name="note" className="input" /></Field>
        <button className="btn primary">حفظ</button></form></Modal>}
    </>
  );
}
