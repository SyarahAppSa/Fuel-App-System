// الدخول إلى حساب العميل من الأدمن الرئيسي: نافذة الدخول، الشريط الثابت أثناء الجلسة، وسجل الدخول
import React, { useEffect, useState } from 'react';
import { LogIn, ArrowRightLeft, ShieldCheck, Eye, FileSpreadsheet, Clock, Ban, CheckCircle2, Download } from 'lucide-react';
import { api, useApi, navigate, dt, fail, toast, auth, query, supportEnter, supportReturn } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';

/** زر «الدخول إلى حساب العميل» في تفاصيل الشركة */
export function SupportEnterButton({ company }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  if (company.type !== 'client' || !can(me, 'platform.support')) return null;
  return <>
    <button className="btn sm primary" onClick={() => setOpen(true)}><LogIn size={14} /> الدخول إلى حساب العميل</button>
    {open && <SupportEnterModal company={company} onClose={() => setOpen(false)} />}
  </>;
}

function SupportEnterModal({ company, onClose }) {
  const opts = useApi('/admin/support/options').data;
  const [v, setV] = useState({ reason: '', note: '', minutes: 30, grants: [], can_export: false });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const r = await api(`/admin/companies/${company.id}/support`, { method: 'POST', body: v }); supportEnter(r.token, `/admin/companies/${company.id}`); }
    catch (e) { fail(e); setBusy(false); }
  };
  return (
    <Modal title={`الدخول إلى حساب ${company.name_ar}`} onClose={onClose}
      footer={<><button className="btn primary" disabled={!v.reason || busy} onClick={go}><LogIn size={15} /> دخول</button><button className="btn" onClick={onClose}>إلغاء</button></>}>
      {!opts ? <Spinner /> : <div className="stack">
        <Alert tone="info">تفتح جلسة دعم مؤقتة بحسابك أنت، دون كلمة مرور العميل أو رمز تحققه. ترى لوحة التحكم كما يراها مدير حساب الشركة، والجلسة <b>للمشاهدة فقط</b>. كل ما تفعله يُسجَّل باسمك.</Alert>
        <Field label="سبب الدخول"><select className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })}><option value="">اختر السبب</option>{opts.reasons.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="تفاصيل (اختياري)" hint="مثال: رقم البلاغ أو رقم الرحلة"><input className="input" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        <Field label="مدة الجلسة"><select className="input" value={v.minutes} onChange={(e) => setV({ ...v, minutes: Number(e.target.value) })}>{opts.durations.map((m) => <option key={m} value={m}>{m} دقيقة</option>)}</select></Field>
        {(opts.grants.length > 0 || opts.can_export) && <div className="card" style={{ padding: 12 }}>
          <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>صلاحيات إضافية لهذه الجلسة فقط</div>
          {opts.grants.map((g) => <label key={g.key} className="row small"><input type="checkbox" checked={v.grants.includes(g.key)} onChange={(e) => setV({ ...v, grants: e.target.checked ? [...v.grants, g.key] : v.grants.filter((x) => x !== g.key) })} /> {g.label}</label>)}
          {opts.can_export && <label className="row small"><input type="checkbox" checked={v.can_export} onChange={(e) => setV({ ...v, can_export: e.target.checked })} /> تصدير التقارير (Excel)</label>}
          <div className="tiny muted" style={{ marginTop: 6 }}>تعديل الأرصدة، والتحويلات المالية، وتغيير صلاحيات مستخدمي العميل لا تتم من جلسة الدعم أبدًا — تمر عبر إجراءات الاعتماد المخصصة لها.</div>
        </div>}
      </div>}
    </Modal>
  );
}

/** الشريط الثابت طوال الجلسة */
export function SupportBar({ me }) {
  const s = me.support;
  const [left, setLeft] = useState(() => new Date(s.expires_at) - Date.now());
  useEffect(() => { const t = setInterval(() => setLeft(new Date(s.expires_at) - Date.now()), 15000); return () => clearInterval(t); }, [s.expires_at]);
  useEffect(() => { if (left <= 0) back(); }, [left]);
  // بدون صلاحية التصدير: روابط Excel/CSV/PDF تُمنع بإشعار واضح بدل صفحة خطأ (والخادم يرفضها أيضًا)
  useEffect(() => {
    if (s.can_export) return;
    const h = (e) => { const a = e.target.closest?.('a[href^="/api/"]'); if (!a) return; const u = a.getAttribute('href');
      if (/\.(xlsx|csv|pdf)(\?|$)|format=(xlsx|csv|pdf)|\/export\/|template|\/print(\?|$)|\/qr\/labels/.test(u)) { e.preventDefault(); e.stopPropagation(); toast('التصدير من حساب العميل يحتاج صلاحية تصدير منفصلة لجلسة الدعم', 'bad'); } };
    document.addEventListener('click', h, true); return () => document.removeEventListener('click', h, true);
  }, [s.can_export]);
  const back = async () => {
    try { await api('/support/end', { method: 'POST' }); } catch {}
    const r = supportReturn();
    if (r) { auth.token = r.token; location.href = r.to; } else { auth.token = null; location.href = '/'; }
  };
  const mins = Math.max(0, Math.ceil(left / 60000));
  return (
    <div className="rolebar support-bar" role="status">
      <ShieldCheck size={18} />
      <span className="grow">أنت الآن داخل حساب <b>{s.company_name}</b> بصفة أدمن فيول آب
        <span className="rb-long"> · {s.grants.length ? 'مشاهدة + إجراءات محددة' : 'مشاهدة فقط'}{s.can_export ? ' · التصدير مسموح' : ''} · السبب: {s.reason}</span></span>
      <span className="demo-badge" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', borderColor: 'rgba(255,255,255,.25)' }}><Clock size={12} /> {mins} د</span>
      <button onClick={back}><ArrowRightLeft size={14} /> العودة إلى الأدمن الرئيسي</button>
    </div>
  );
}

/** تقرير «سجل دخول الأدمن إلى حسابات العملاء» */
export function SupportLog() {
  const me = useMe();
  const [f, setF] = useState({ company_id: '', from: '', to: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const r = useApi('/admin/support-sessions?' + qs, [qs]);
  const companies = useApi('/admin/companies?type=client').data;
  const [open, setOpen] = useState(null);
  const ended = query().support_ended;
  const end = async (id) => { try { await api(`/admin/support-sessions/${id}/end`, { method: 'POST' }); toast('أُنهيت الجلسة'); r.reload(); } catch (e) { fail(e); } };
  const KIND = { allowed: ['good', 'منفذ'], audit: ['good', 'منفذ'], denied: ['bad', 'مرفوض'], export: ['info', 'تصدير'] };
  const clients = (Array.isArray(companies) ? companies : companies?.rows || companies?.companies || []).filter((c) => !c.type || c.type === 'client');
  return (
    <>
      <Title sub="من دخل، إلى أي شركة، لماذا، متى، وماذا فعل">سجل دخول الأدمن إلى حسابات العملاء</Title>
      {ended && <div className="mb"><Alert tone="info">انتهت جلسة الدعم وعدت إلى الأدمن الرئيسي.</Alert></div>}
      <div className="filters">
        <select className="input" value={f.company_id} onChange={(e) => setF({ ...f, company_id: e.target.value })}><option value="">كل الشركات</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name_ar || c.name}</option>)}</select>
        <label className="field"><span>من</span><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="field"><span>إلى</span><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <div className="grow" />
        {can(me, 'platform.export') && <a className="btn outline-good" href={`/api/admin/support-sessions?${qs}${qs ? '&' : ''}format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> تحميل Excel</a>}
      </div>
      <Card flush>{r.loading ? <Spinner /> : !r.data?.length ? <Empty>لا توجد جلسات</Empty> : <div className="tscroll"><table className="t">
        <thead><tr><th>الأدمن</th><th>الشركة</th><th>سبب الدخول</th><th>الصلاحية</th><th>البداية</th><th>النهاية</th><th>الإجراءات</th><th></th></tr></thead>
        <tbody>{r.data.map((s) => <React.Fragment key={s.id}>
          <tr className="click" onClick={() => setOpen(open === s.id ? null : s.id)} data-support-row={s.id}>
            <td><b>{s.admin_name}</b><div className="tiny muted">{s.admin_email}</div></td>
            <td>{s.company_name}</td><td className="small">{s.reason}</td>
            <td className="small"><Chip tone={s.mode_ar === 'مشاهدة فقط' ? '' : 'warn'}><Eye size={12} /> {s.mode_ar}</Chip>{s.can_export ? <div className="tiny muted">التصدير مسموح</div> : null}</td>
            <td className="small">{dt(s.started_at)}</td>
            <td className="small">{s.status === 'active' ? <Chip tone="good">نشطة الآن</Chip> : <>{dt(s.ended_at)}<div className="tiny muted">{s.end_reason}</div></>}</td>
            <td className="small"><span style={{ color: 'var(--good)' }}>{s.allowed} منفذ</span> · <span style={{ color: 'var(--bad)' }}>{s.denied} مرفوض</span> · {s.exports} تصدير</td>
            <td>{s.status === 'active' && can(me, 'platform.admin') && <button className="btn sm" onClick={(e) => { e.stopPropagation(); end(s.id); }}><Ban size={13} /> إنهاء</button>}</td>
          </tr>
          {open === s.id && <tr><td colSpan={8} style={{ background: 'var(--bg, #f6f7fb)' }}>
            {!s.actions.length ? <div className="small muted">لم يُنفذ أي إجراء — مشاهدة فقط.</div> : s.actions.map((a, i) => <div key={i} className="small" style={{ marginBottom: 4 }}>
              <span className="tiny muted">{dt(a.at)}</span> <Chip tone={KIND[a.kind][0]}>{KIND[a.kind][1]}</Chip> {a.label} <span className="tiny muted" style={{ direction: 'ltr', unicodeBidi: 'embed' }}>{a.path}</span></div>)}
          </td></tr>}
        </React.Fragment>)}</tbody></table></div>}</Card>
    </>
  );
}
void CheckCircle2; void Download;
