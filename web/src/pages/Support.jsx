// موظفو الدعم وصلاحيات الوصول للعملاء، الدخول إلى حساب العميل، الشريط الثابت، وسجل الدخول
import React, { useEffect, useMemo, useState } from 'react';
import { LogIn, ArrowRightLeft, ShieldCheck, Eye, FileSpreadsheet, Clock, Ban, UserPlus, KeyRound, Pause, Play, Trash2, Pencil, Building2 } from 'lucide-react';
import { api, useApi, navigate, dt, dOnly, fail, toast, auth, query, supportEnter, supportReturn } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert } from '../ui.jsx';
import { Title, useMe, can, exportKeys } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';

/* ================================================================== */
/* جدول الصلاحيات: مفتاح مستقل لكل إجراء + قوالب                         */
/* ================================================================== */
export function PermMatrix({ catalog, value, onChange, readOnly }) {
  const set = new Set(value);
  const toggle = (k, on) => {
    const next = new Set(set); const [sec, act] = k.split('.');
    if (on) { next.add(k); next.add(sec + '.view'); } else { next.delete(k); if (act === 'view') for (const x of [...next]) if (x.startsWith(sec + '.')) next.delete(x); }
    onChange([...next]);
  };
  return (
    <div className="tscroll"><table className="t perm-matrix">
      <thead><tr><th>القسم</th><th>الصلاحيات</th>{!readOnly && <th style={{ width: 90 }}>الكل</th>}</tr></thead>
      <tbody>{catalog.sections.map((s) => {
        const keys = s.actions.map(([a]) => `${s.key}.${a}`); const all = keys.every((k) => set.has(k));
        return <tr key={s.key}><td><b>{s.label}</b></td>
          <td><div className="perm-row">{s.actions.map(([a, l]) => { const k = `${s.key}.${a}`; const on = set.has(k);
            return <label key={k} className={'perm' + (on ? ' on' : '')} data-perm={k}><input type="checkbox" disabled={readOnly} checked={on} onChange={(e) => toggle(k, e.target.checked)} /><span>{l}</span></label>; })}</div></td>
          {!readOnly && <td><button type="button" className="btn sm ghost" onClick={() => onChange(all ? [...set].filter((k) => !k.startsWith(s.key + '.')) : [...new Set([...set, ...keys])])}>{all ? 'إلغاء' : 'تفعيل الكل'}</button></td>}</tr>;
      })}</tbody></table></div>
  );
}
function Templates({ catalog, value, onPick }) {
  const match = catalog.templates.find((t) => t.perms.length === value.length && t.perms.every((k) => value.includes(k)));
  return <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}><span className="small muted">قالب جاهز:</span>
    {catalog.templates.map((t) => <button type="button" key={t.key} className={'btn sm' + (match?.key === t.key ? ' primary' : '')} onClick={() => onPick(t)}>{t.label}</button>)}
    <Chip>{match ? match.label : 'مخصص'} · {value.filter((k) => !k.endsWith('.view')).length} إجراء</Chip></div>;
}

/* ================================================================== */
/* الدخول                                                              */
/* ================================================================== */
/** زر «الدخول إلى حساب العميل» في تفاصيل الشركة (الأدمن الرئيسي) */
export function SupportEnterButton({ company }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  if (company.type !== 'client' || !can(me, 'platform.support')) return null;
  return <>
    <button className="btn sm primary" onClick={() => setOpen(true)}><LogIn size={14} /> الدخول إلى حساب العميل</button>
    {open && <EnterModal company={company} onClose={() => setOpen(false)} back={`/admin/companies/${company.id}`} />}
  </>;
}

function EnterModal({ company, access, onClose, back }) {
  const me = useMe();
  const cat = useApi('/admin/support/catalog').data;
  const isAdmin = can(me, 'platform.admin');
  const [v, setV] = useState({ reason: '', note: '', minutes: 30, perms: null });
  const [busy, setBusy] = useState(false);
  const perms = v.perms || cat?.templates.find((t) => t.key === 'view_only').perms || [];
  const go = async () => {
    setBusy(true);
    try { const r = await api(`/admin/companies/${company.id}/support`, { method: 'POST', body: { reason: v.reason, note: v.note, minutes: v.minutes, ...(isAdmin ? { perms } : {}) } }); supportEnter(r.token, back); }
    catch (e) { fail(e); setBusy(false); }
  };
  return (
    <Modal title={`الدخول إلى حساب ${company.name_ar}`} onClose={onClose} wide
      footer={<><button className="btn primary" disabled={!v.reason || busy} onClick={go} data-enter><LogIn size={15} /> دخول</button><button className="btn" onClick={onClose}>إلغاء</button></>}>
      {!cat ? <Spinner /> : <div className="stack">
        <Alert tone="info">تفتح جلسة دعم مؤقتة بحسابك أنت، دون كلمة مرور العميل أو رمز تحققه. تظهر لك الأقسام والإجراءات المصرّح بها فقط، وكل ما تفعله يُسجَّل باسمك مع القيمة قبل وبعد.</Alert>
        <div className="grid g3">
          <Field label="سبب الدخول"><select className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })}><option value="">اختر السبب</option>{cat.reasons.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="تفاصيل (اختياري)"><input className="input" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="رقم البلاغ أو الرحلة" /></Field>
          <Field label="مدة الجلسة"><select className="input" value={v.minutes} onChange={(e) => setV({ ...v, minutes: Number(e.target.value) })}>{cat.durations.map((m) => <option key={m} value={m}>{m} دقيقة</option>)}</select></Field>
        </div>
        {isAdmin ? <>
          <Templates catalog={cat} value={perms} onPick={(t) => setV({ ...v, perms: t.perms })} />
          <PermMatrix catalog={cat} value={perms} onChange={(p) => setV({ ...v, perms: p })} />
        </> : access && <>
          <div className="small"><b>نطاقك:</b> {access.scope_ar} · <b>{access.kind === 'temporary' ? `مؤقتة حتى ${dOnly(access.expires_at)}` : 'مستمرة'}</b></div>
          <PermMatrix catalog={cat} value={access.perms} readOnly onChange={() => {}} />
        </>}
      </div>}
    </Modal>
  );
}

/** الصفحة الرئيسية لموظف الدعم: الشركات المسموح له بدخولها */
export function SupportHome() {
  const r = useApi('/admin/support/companies');
  const [enter, setEnter] = useState(null);
  const ended = query().support_ended;
  return (
    <>
      <Title sub="الشركات المسموح لك بدخول حساباتها وصلاحياتك في كل منها">حسابات العملاء</Title>
      {ended && <div className="mb"><Alert tone="info">انتهت جلسة الدعم وعدت إلى الأدمن.</Alert></div>}
      {r.loading ? <Spinner /> : !r.data.length ? <Empty>لا توجد شركات مسموح لك بدخولها حاليًا — تواصل مع مدير المنصة.</Empty> : <div className="grid g2">{r.data.map((c) => (
        <Card key={c.id} title={c.name_ar} icon={<Building2 size={17} color="var(--brand)" />} actions={<button className="btn sm primary" onClick={() => setEnter(c)} data-company={c.id}><LogIn size={14} /> الدخول إلى حساب العميل</button>}>
          {c.access && <div className="stack" style={{ gap: 4 }}>
            <div className="small"><b>النطاق:</b> {c.access.scope_ar}</div>
            <div className="small"><b>الصلاحية:</b> {c.access.template_ar} · {c.access.perms.filter((k) => !k.endsWith('.view')).length} إجراء · {c.access.kind === 'temporary' ? `مؤقتة حتى ${dOnly(c.access.expires_at)}` : 'مستمرة'}</div>
          </div>}
        </Card>))}</div>}
      {enter && <EnterModal company={enter} access={enter.access} onClose={() => setEnter(null)} back="/" />}
    </>
  );
}

/* ================================================================== */
/* الشريط الثابت طوال الجلسة                                             */
/* ================================================================== */
export function SupportBar({ me, reloadMe }) {
  const s = me.support;
  const [left, setLeft] = useState(() => new Date(s.expires_at) - Date.now());
  useEffect(() => { const t = setInterval(() => setLeft(new Date(s.expires_at) - Date.now()), 15000); return () => clearInterval(t); }, [s.expires_at]);
  // سحب صلاحية أو إيقافها من الأدمن ينعكس على الواجهة خلال ثوانٍ (والخادم يطبقه فورًا)
  useEffect(() => { const t = setInterval(() => reloadMe?.(), 20000); return () => clearInterval(t); }, []);
  useEffect(() => { if (left <= 0) back(); }, [left]);
  useEffect(() => {
    const h = (e) => { const a = e.target.closest?.('a[href^="/api/"]'); if (!a) return; const u = a.getAttribute('href');
      if (/\.(xlsx|csv|pdf)(\?|$)|format=(xlsx|csv|pdf)|\/export\/|template|\/print(\?|$)/.test(u) && !exportKeys(u).some((k) => s.perms.includes(k))) {
        e.preventDefault(); e.stopPropagation(); toast('التصدير يحتاج صلاحية «التقارير: تنزيل Excel» لموظف الدعم', 'bad'); } };
    document.addEventListener('click', h, true); return () => document.removeEventListener('click', h, true);
  }, [s.perms.join()]);
  const back = async () => {
    try { await api('/support/end', { method: 'POST' }); } catch {}
    const r = supportReturn();
    if (r) { auth.token = r.token; location.href = r.to; } else { auth.token = null; location.href = '/'; }
  };
  const actions = s.perms.filter((k) => !k.endsWith('.view')).length;
  const mins = Math.max(0, Math.ceil(left / 60000));
  return (
    <div className="rolebar support-bar" role="status">
      <ShieldCheck size={18} />
      <span className="grow">أنت الآن داخل حساب <b>{s.company_name}</b> بصفة دعم فني{s.branches?.length ? ` (${s.branches.join('، ')})` : ''}
        <span className="rb-long"> · {s.staff_name} · {actions ? `${actions} إجراء مسموح` : 'مشاهدة فقط'} · السبب: {s.reason}</span></span>
      <span className="demo-badge" style={{ background: 'rgba(255,255,255,.16)', color: '#fff', borderColor: 'rgba(255,255,255,.25)' }}><Clock size={12} /> {mins} د</span>
      <button onClick={back}><ArrowRightLeft size={14} /> العودة إلى الأدمن</button>
    </div>
  );
}

/* ================================================================== */
/* «موظفو الدعم وصلاحيات الوصول للعملاء»                                 */
/* ================================================================== */
function AccessEditor({ staff, access, catalog, onClose, onDone }) {
  const companies = useApi('/admin/companies?type=client').data;
  const clients = (companies || []).filter((c) => c.type === 'client');
  const [v, setV] = useState(() => access ? { scope: access.company_id ? 'company' : 'all', company_id: access.company_id || '', branch_ids: access.branch_ids, project_ids: access.project_ids, kind: access.kind,
    expires_at: access.expires_at ? new Date(new Date(access.expires_at).getTime() + 3 * 3600e3).toISOString().slice(0, 10) : '', perms: access.perms, note: access.note || '' }
    : { scope: 'company', company_id: '', branch_ids: [], project_ids: [], kind: 'permanent', expires_at: '', perms: catalog.templates[0].perms, note: '' });
  const org = useApi(v.company_id ? '/admin/support/org/' + v.company_id : null, [v.company_id]).data;
  const tog = (k, id) => setV({ ...v, [k]: v[k].includes(id) ? v[k].filter((x) => x !== id) : [...v[k], id] });
  const save = async () => {
    try {
      const body = { ...v, company_id: v.scope === 'all' ? null : v.company_id, expires_at: v.kind === 'temporary' ? v.expires_at : null };
      if (access) await api('/admin/support-access/' + access.id, { method: 'PUT', body }); else await api(`/admin/support-staff/${staff.id}/access`, { method: 'POST', body });
      toast(access ? 'حُدّثت الصلاحية — تنعكس فورًا على أي جلسة مفتوحة' : 'مُنحت الصلاحية'); onDone();
    } catch (e) { fail(e); }
  };
  return (
    <Modal wide title={`${access ? 'تعديل صلاحية' : 'منح صلاحية وصول'} — ${staff.name}`} onClose={onClose}
      footer={<><button className="btn primary" onClick={save} data-save-access disabled={v.scope === 'company' && !v.company_id}>حفظ</button><button className="btn" onClick={onClose}>إلغاء</button></>}>
      <div className="stack">
        <Card title="١. العملاء والفروع">
          <div className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
            <label className="row small"><input type="radio" checked={v.scope === 'all'} onChange={() => setV({ ...v, scope: 'all', company_id: '', branch_ids: [], project_ids: [] })} /> كل العملاء</label>
            <label className="row small"><input type="radio" checked={v.scope === 'company'} onChange={() => setV({ ...v, scope: 'company' })} /> شركة محددة</label>
          </div>
          {v.scope === 'company' && <div className="stack mt" style={{ gap: 8 }}>
            <select className="input" value={v.company_id} onChange={(e) => setV({ ...v, company_id: e.target.value, branch_ids: [], project_ids: [] })} data-company-select><option value="">اختر الشركة</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}</select>
            {org && <>
              <div className="small muted">اترك الفروع والمشاريع بلا تحديد لمنح الشركة كاملة، أو حدد فروعًا/مشاريع بعينها:</div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{org.branches.map((b) => <label key={b.id} className={'perm' + (v.branch_ids.includes(b.id) ? ' on' : '')} data-branch={b.name}><input type="checkbox" checked={v.branch_ids.includes(b.id)} onChange={() => tog('branch_ids', b.id)} /><span>فرع: {b.name}</span></label>)}</div>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{org.projects.filter((p) => !v.branch_ids.includes(p.branch_id)).map((p) => <label key={p.id} className={'perm' + (v.project_ids.includes(p.id) ? ' on' : '')}><input type="checkbox" checked={v.project_ids.includes(p.id)} onChange={() => tog('project_ids', p.id)} /><span>مشروع: {p.code}</span></label>)}</div>
            </>}
          </div>}
          <div className="row mt" style={{ flexWrap: 'wrap', gap: 14 }}>
            <label className="row small"><input type="radio" checked={v.kind === 'permanent'} onChange={() => setV({ ...v, kind: 'permanent' })} /> صلاحية مستمرة (يوقفها الأدمن)</label>
            <label className="row small"><input type="radio" checked={v.kind === 'temporary'} onChange={() => setV({ ...v, kind: 'temporary' })} /> مؤقتة لمتابعة حالة حتى</label>
            {v.kind === 'temporary' && <input type="date" className="input" style={{ width: 'auto' }} value={v.expires_at} onChange={(e) => setV({ ...v, expires_at: e.target.value })} />}
          </div>
          <Field label="ملاحظة"><input className="input" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="مثال: متابعة بلاغ 4512" /></Field>
        </Card>
        <Card title="٢. ما يقدر يسويه داخل حساب العميل">
          <Templates catalog={catalog} value={v.perms} onPick={(t) => setV({ ...v, perms: t.perms })} />
          <div className="mt"><PermMatrix catalog={catalog} value={v.perms} onChange={(p) => setV({ ...v, perms: p })} /></div>
        </Card>
      </div>
    </Modal>
  );
}

export function SupportStaff() {
  const r = useApi('/admin/support-staff');
  const cat = useApi('/admin/support/catalog').data;
  const [edit, setEdit] = useState(null); const [add, setAdd] = useState(false); const [nu, setNu] = useState({ name: '', email: '', phone: '' }); const [created, setCreated] = useState(null);
  const act = async (id, a, msg) => { try { await api(`/admin/support-access/${id}/${a}`, { method: 'POST' }); toast(msg); r.reload(); } catch (e) { fail(e); } };
  const create = async () => { try { const x = await api('/admin/support-staff', { method: 'POST', body: nu }); setCreated(x); r.reload(); } catch (e) { fail(e); } };
  const TONE = { active: 'good', suspended: 'warn', expired: '', revoked: 'bad' };
  const staff = r.data || [];
  return (
    <>
      <Title sub="لكل موظف: العملاء والفروع المسموح بها، وكل إجراء بمفتاح مستقل">موظفو الدعم وصلاحيات الوصول للعملاء</Title>
      <div className="row toolbar"><StatBar icon={KeyRound} items={[['موظفو الدعم', staff.length], ['صلاحيات سارية', staff.reduce((a, s) => a + s.access.filter((x) => x.state === 'active').length, 0)], ['داخل حسابات الآن', staff.filter((s) => s.open_session).length]]} />
        <div className="grow" /><button className="btn primary" onClick={() => setAdd(true)}><UserPlus size={15} /> إضافة موظف دعم</button></div>
      {r.loading || !cat ? <Spinner /> : !staff.length ? <Empty>لا يوجد موظفو دعم</Empty> : <div className="stack">{staff.map((s) => (<div key={s.id} data-staff={s.email}>
        <Card title={<span>{s.name} <span className="small muted">{s.email}</span></span>}
          actions={<>{s.open_session && <Chip tone="info">داخل حساب {s.open_session.company_name} الآن</Chip>}<button className="btn sm primary" onClick={() => setEdit({ staff: s })}><KeyRound size={14} /> منح صلاحية وصول</button></>}>
          {!s.access.length ? <div className="small muted">لا توجد صلاحيات — لن يرى أي شركة.</div> : <div className="tscroll"><table className="t">
            <thead><tr><th>النطاق</th><th>الصلاحيات</th><th>النوع</th><th>الحالة</th><th>آخر تعديل</th><th></th></tr></thead>
            <tbody>{s.access.map((a) => <tr key={a.id} data-access={a.id}>
              <td><b>{a.scope_ar}</b>{a.note && <div className="tiny muted">{a.note}</div>}</td>
              <td className="small">{a.template_ar}<div className="tiny muted">{a.perms.filter((k) => !k.endsWith('.view')).map((k) => cat.sections.find((x) => x.key === k.split('.')[0]).actions.find(([x]) => x === k.split('.')[1])[1] + ' ' + cat.sections.find((x) => x.key === k.split('.')[0]).label.split(' ')[0]).join('، ') || 'مشاهدة فقط'}</div></td>
              <td className="small">{a.kind === 'temporary' ? <>مؤقتة<div className="tiny muted">حتى {dOnly(a.expires_at)}</div></> : 'مستمرة'}</td>
              <td><Chip tone={TONE[a.state]}>{a.state_ar}</Chip></td><td className="tiny muted">{dt(a.updated_at)}</td>
              <td><div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                <button className="btn sm" onClick={() => setEdit({ staff: s, access: a })} title="تعديل"><Pencil size={13} /> تعديل</button>
                {a.status === 'active' ? <button className="btn sm" onClick={() => act(a.id, 'suspend', 'أُوقفت الصلاحية')} title="إيقاف"><Pause size={13} /></button> : <button className="btn sm" onClick={() => act(a.id, 'resume', 'استُؤنفت الصلاحية')} title="استئناف"><Play size={13} /></button>}
                <button className="btn sm" onClick={() => confirm('سحب الصلاحية نهائيًا؟') && act(a.id, 'revoke', 'سُحبت الصلاحية')} title="سحب"><Trash2 size={13} /></button></div></td>
            </tr>)}</tbody></table></div>}
          <div className="tiny muted" style={{ marginTop: 6 }}>{s.sessions.n} جلسة دخول{s.sessions.last ? ` · آخرها ${dt(s.sessions.last)}` : ''}</div>
        </Card></div>))}</div>}
      {edit && cat && <AccessEditor staff={edit.staff} access={edit.access} catalog={cat} onClose={() => setEdit(null)} onDone={() => { setEdit(null); r.reload(); }} />}
      {add && <Modal title="إضافة موظف دعم" onClose={() => { setAdd(false); setCreated(null); }} footer={!created && <button className="btn primary" onClick={create}>إضافة</button>}>
        {created ? <Alert tone="good">أُضيف الموظف.{created.temp_password && <> كلمة المرور المؤقتة: <b className="num">{created.temp_password}</b> (تظهر مرة واحدة)</>} امنحه الآن صلاحية الوصول لعميل.</Alert> : <div className="stack">
          <Field label="الاسم"><input className="input" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field>
          <Field label="البريد"><input className="input" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /></Field>
          <Field label="الجوال"><input className="input" value={nu.phone} onChange={(e) => setNu({ ...nu, phone: e.target.value })} /></Field></div>}
      </Modal>}
    </>
  );
}

/* ================================================================== */
/* سجل الدخول                                                          */
/* ================================================================== */
export function SupportLog() {
  const me = useMe();
  const [f, setF] = useState({ company_id: '', from: '', to: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const r = useApi('/admin/support-sessions?' + qs, [qs]);
  const companies = useApi('/admin/companies?type=client').data;
  const [open, setOpen] = useState(null);
  const ended = query().support_ended;
  const end = async (id) => { try { await api(`/admin/support-sessions/${id}/end`, { method: 'POST' }); toast('أُنهيت الجلسة'); r.reload(); } catch (e) { fail(e); } };
  const KIND = { allowed: ['good', 'منفذ'], denied: ['bad', 'مرفوض'], export: ['info', 'تصدير'] };
  const clients = (companies || []).filter((c) => c.type === 'client');
  return (
    <>
      <Title sub="من دخل، إلى أي شركة، لماذا، متى، وماذا غيّر (قبل ← بعد)">سجل الدخول إلى حسابات العملاء</Title>
      {ended && <div className="mb"><Alert tone="info">انتهت جلسة الدعم وعدت إلى الأدمن الرئيسي.</Alert></div>}
      <div className="filters">
        <select className="input" value={f.company_id} onChange={(e) => setF({ ...f, company_id: e.target.value })}><option value="">كل الشركات</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}</select>
        <label className="field"><span>من</span><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="field"><span>إلى</span><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        <div className="grow" />
        {can(me, 'platform.export') && <a className="btn outline-good" href={`/api/admin/support-sessions?${qs}${qs ? '&' : ''}format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> تحميل Excel</a>}
      </div>
      <Card flush>{r.loading ? <Spinner /> : !r.data?.length ? <Empty>لا توجد جلسات</Empty> : <div className="tscroll"><table className="t">
        <thead><tr><th>من دخل</th><th>الشركة / النطاق</th><th>سبب الدخول</th><th>الصلاحية</th><th>البداية</th><th>النهاية</th><th>الإجراءات</th><th></th></tr></thead>
        <tbody>{r.data.map((s) => <React.Fragment key={s.id}>
          <tr className="click" onClick={() => setOpen(open === s.id ? null : s.id)} data-support-row={s.id}>
            <td><b>{s.admin_name}</b><div className="tiny muted">{s.role_ar} · {s.admin_email}</div></td>
            <td>{s.company_name}<div className="tiny muted">{s.scope_ar}</div></td><td className="small">{s.reason}</td>
            <td className="small"><Chip tone={s.mode_ar === 'مشاهدة فقط' ? '' : 'warn'}><Eye size={12} /> {s.mode_ar}</Chip></td>
            <td className="small">{dt(s.started_at)}</td>
            <td className="small">{s.status === 'active' ? <Chip tone="good">نشطة الآن</Chip> : <>{dt(s.ended_at)}<div className="tiny muted">{s.end_reason}</div></>}</td>
            <td className="small"><span style={{ color: 'var(--good)' }}>{s.allowed} منفذ</span> · <span style={{ color: 'var(--bad)' }}>{s.denied} مرفوض</span> · {s.exports} تصدير</td>
            <td>{s.status === 'active' && can(me, 'platform.admin') && <button className="btn sm" onClick={(e) => { e.stopPropagation(); end(s.id); }}><Ban size={13} /> إنهاء</button>}</td>
          </tr>
          {open === s.id && <tr><td colSpan={8} style={{ background: 'var(--bg, #f6f7fb)' }}>
            {!s.actions.length ? <div className="small muted">لم يُنفذ أي إجراء — مشاهدة فقط.</div> : s.actions.map((a, i) => <div key={i} className="small" style={{ marginBottom: 6 }}>
              <span className="tiny muted">{dt(a.at)}</span> <Chip tone={KIND[a.kind][0]}>{KIND[a.kind][1]}</Chip> <b>{a.label}</b> {a.note && <span className="tiny muted">— {a.note}</span>}
              {a.changes?.length > 0 && <div className="tiny" style={{ marginInlineStart: 14 }}>{a.changes.map((c) => <div key={c.field}>{c.field}: <s className="muted">{String(c.from ?? '—')}</s> ← <b>{String(c.to ?? '—')}</b></div>)}</div>}</div>)}
          </td></tr>}
        </React.Fragment>)}</tbody></table></div>}</Card>
    </>
  );
}
void useMemo;
