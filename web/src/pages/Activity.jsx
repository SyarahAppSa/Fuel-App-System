// «سجل دخول المستخدمين»: الجلسات (كل جهاز مستقل)، نشاط المستخدم مرتبط بجلسته، ومحاولات الدخول
import React, { useState } from 'react';
import { FileSpreadsheet, Monitor, Smartphone, Tablet, Server, ShieldCheck, History, LogIn } from 'lucide-react';
import { useApi, dt, auth } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal } from '../ui.jsx';
import { Title } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
const TONE = { active: 'good', idle: 'warn', logged_out: '', ended: 'bad' };
const DevIcon = ({ d }) => { const I = d === 'جوال' ? Smartphone : d === 'جهاز لوحي' ? Tablet : d === 'خادم/برنامج' ? Server : Monitor; return <I size={14} />; };
const time = (iso) => new Date(iso).toLocaleTimeString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit' });

function Changes({ a }) {
  const [open, setOpen] = useState(false);
  return <>
    {a.changes?.length > 0 && <div className="tiny" style={{ marginTop: 4 }}>{a.changes.map((c, i) => <div key={i}>{c.field}: <s className="muted">{String(c.from ?? '—')}</s> ← <b>{String(c.to ?? '—')}</b></div>)}</div>}
    {a.items?.length > 0 && <div style={{ marginTop: 4 }}>
      <button className="btn sm ghost" onClick={() => setOpen(!open)}>{open ? 'إخفاء' : 'عرض'} تفاصيل {a.items.length} سجل</button>
      {open && <div className="tscroll" style={{ maxHeight: 260, marginTop: 4 }}><table className="t"><thead><tr><th>السجل</th><th>قبل</th><th>بعد / التغيير</th></tr></thead><tbody>{a.items.map((i, k) => <tr key={k}>
        <td><b>{i.ref}</b></td>
        <td className="tiny">{i.before ? Object.entries(i.before).filter(([x]) => !x.startsWith('_')).map(([x, v]) => `${x}: ${v ?? '—'}`).join('، ') : '—'}</td>
        <td className="tiny">{i.changes ? i.changes.map((c) => `${c.field}: ${c.from ?? '—'} ← ${c.to ?? '—'}`).join('، ') : i.after ? Object.entries(i.after).filter(([x]) => !x.startsWith('_')).map(([x, v]) => `${x}: ${v ?? '—'}`).join('، ') : '—'}</td></tr>)}</tbody></table></div>}
    </div>}
  </>;
}

/** سطر النشاط بصيغة: 10:35 ص — أحمد، مشرف فرع الرياض — عدّل رصيد المعدة EQ-025 من 150 إلى 300 لتر — جلسة S-2041 */
function ActivityLine({ a, showSession = true }) {
  return (
    <div className="act-line" data-activity={a.ref || a.action}>
      <div className="act-time"><b>{time(a.at)}</b><div className="tiny muted">{new Date(a.at).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short' })}</div></div>
      <div className="grow">
        <div><b>{a.who_ar}</b><span className="muted small">، {a.role_ar}{a.branch_name ? ` ${a.branch_name}` : ''}{a.company_name ? ` · ${a.company_name}` : ''}</span></div>
        <div>{a.summary}{showSession && a.session_no && <span className="muted small"> — جلسة رقم <b>{a.session_no}</b></span>}</div>
        {a.support_reason && <div className="tiny" style={{ color: 'var(--warn)' }}><ShieldCheck size={11} /> دخول دعم: {a.support_reason}</div>}
        <Changes a={a} />
      </div>
      <Chip>{a.category_ar}</Chip>
    </div>
  );
}

function SessionModal({ id, onClose }) {
  const r = useApi('/activity/sessions/' + id, [id]);
  const s = r.data;
  return (
    <Modal wide title={s ? `نشاط المستخدم — جلسة ${s.no}` : 'نشاط المستخدم'} onClose={onClose}>
      {!s ? <Spinner /> : <div className="stack">
        <div className="grid g4" style={{ gap: 10 }}>
          {[['المستخدم', s.who_ar], ['الدور', s.role_ar], ['الشركة / الفرع', `${s.company_name || '—'}${s.branch_name ? ' · ' + s.branch_name : ''}`], ['طريقة الدخول', s.kind_ar],
            ['الدخول', dt(s.started_at)], ['الخروج / الانتهاء', s.ended_at ? dt(s.ended_at) : '—'], ['IP', s.ip || '—'], ['الجهاز', `${s.device || '—'} · ${s.os || ''} · ${s.browser || ''}`]].map(([k, v]) =>
            <div key={k}><div className="tiny muted">{k}</div><div className="small" style={{ fontWeight: 600 }}>{v}</div></div>)}
        </div>
        <div className="row"><Chip tone={TONE[s.status]}>{s.status_ar}</Chip><span className="small muted">آخر نشاط {dt(s.last_seen_at)}</span>{s.support_reason && <Chip tone="warn">سبب دخول الدعم: {s.support_reason}</Chip>}</div>
        <Card title={`الإجراءات بالترتيب الزمني (${s.activity.length})`} flush>
          {!s.activity.length ? <Empty>لم يُنفذ أي إجراء يغيّر بيانات في هذه الجلسة</Empty> : <div className="act-list">{s.activity.map((a) => <ActivityLine key={a.id} a={a} showSession={false} />)}</div>}
        </Card>
      </div>}
    </Modal>
  );
}

export function UserActivity() {
  const opt = useApi('/activity/options').data;
  const [tab, setTab] = useState('sessions');
  const [f, setF] = useState({ company_id: '', branch_id: '', user_id: '', role: '', from: '', to: '', status: '', category: '' });
  const qs = qsOf(f);
  const ss = useApi(tab === 'sessions' ? '/activity/sessions?' + qs : null, [qs, tab]);
  const acts = useApi(tab === 'actions' ? '/activity/actions?' + qs : null, [qs, tab]);
  const at = useApi(tab === 'attempts' ? '/activity/attempts?' + qs : null, [qs, tab]);
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const rows = ss.data || [];
  const branches = (opt?.branches || []).filter((b) => !f.company_id || b.company_id === f.company_id);
  return (
    <>
      <Title sub="مين دخل، متى، من أي جهاز وIP، هل جلسته نشطة، وإيش سوّى داخل الحساب">سجل دخول المستخدمين</Title>
      {!opt ? <Spinner /> : <>
        <div className="card fcard no-print"><div className="fgrid">
          {opt.admin && <label className="field"><span>الشركة</span><select className="input" value={f.company_id} onChange={(e) => setF({ ...f, company_id: e.target.value, branch_id: '' })}><option value="">كل الشركات</option>{opt.companies.map((c) => <option key={c.id} value={c.id}>{c.name_ar}</option>)}</select></label>}
          <label className="field"><span>الفرع</span><select className="input" value={f.branch_id} onChange={set('branch_id')}><option value="">كل الفروع</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="field"><span>المستخدم</span><select className="input" value={f.user_id} onChange={set('user_id')}><option value="">الكل</option>{opt.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label className="field"><span>الدور</span><select className="input" value={f.role} onChange={set('role')}><option value="">كل الأدوار</option>{opt.roles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
          <label className="field"><span>من</span><input type="date" className="input" value={f.from} onChange={set('from')} /></label>
          <label className="field"><span>إلى</span><input type="date" className="input" value={f.to} onChange={set('to')} /></label>
          {tab === 'sessions' && <label className="field"><span>الحالة</span><select className="input" value={f.status} onChange={set('status')}><option value="">الكل</option><option value="active">نشط الآن</option><option value="idle">غير نشط منذ مدة</option><option value="logged_out">سجّل الخروج</option><option value="ended">انتهت الجلسة</option></select></label>}
          {tab !== 'attempts' && <label className="field"><span>نوع الإجراء</span><select className="input" value={f.category} onChange={set('category')}><option value="">الكل</option>{opt.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>}
        </div></div>
        <div className="row toolbar no-print">
          <div className="tabs" style={{ marginBottom: 0, borderBottom: 0 }}>{[['sessions', 'الجلسات'], ['actions', 'نشاط المستخدمين'], ['attempts', 'محاولات الدخول']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
          <div className="grow" /><a className="btn outline-good" href={`/api/activity/export.xlsx?${qs}${qs ? '&' : ''}token=${auth.token}`}><FileSpreadsheet size={16} /> تحميل Excel</a>
        </div>
        {tab === 'sessions' && (ss.loading ? <Spinner /> : <>
          <div className="mb"><StatBar icon={LogIn} items={[['الجلسات', rows.length], ['نشط الآن', rows.filter((r) => r.status === 'active').length], ['غير نشط', rows.filter((r) => r.status === 'idle').length], ['دخول الدعم', rows.filter((r) => r.is_support).length], ['الإجراءات', rows.reduce((a, r) => a + r.actions, 0)]]} /></div>
          <Card flush>{!rows.length ? <Empty>لا توجد جلسات</Empty> : <div className="tscroll"><table className="t">
            <thead><tr><th>الجلسة</th><th>المستخدم والدور</th><th>الشركة / الفرع</th><th>الدخول</th><th>الخروج</th><th>IP</th><th>الجهاز</th><th>الحالة</th><th>الإجراءات</th></tr></thead>
            <tbody>{rows.map((s) => <tr key={s.id} className="click" onClick={() => setOpen(s.id)} data-session={s.no}>
              <td><b className="num">{s.no}</b><div className="tiny muted">{s.kind_ar}</div></td>
              <td><b>{s.who_ar}</b><div className="tiny muted">{s.role_ar}</div>{s.support_reason && <div className="tiny" style={{ color: 'var(--warn)' }}>السبب: {s.support_reason}</div>}</td>
              <td className="small">{s.company_name || '—'}<div className="tiny muted">{s.branch_name || 'كل الفروع'}</div></td>
              <td className="small">{dt(s.started_at)}</td><td className="small">{s.ended_at ? dt(s.ended_at) : '—'}</td>
              <td className="num small" dir="ltr">{s.ip || '—'}</td>
              <td className="small"><DevIcon d={s.device} /> {s.device}<div className="tiny muted">{s.os} · {s.browser}</div></td>
              <td><Chip tone={TONE[s.status]}>{s.status_ar}</Chip><div className="tiny muted">آخر نشاط {dt(s.last_seen_at)}</div></td>
              <td className="num">{s.actions ? <button className="btn sm" onClick={(e) => { e.stopPropagation(); setOpen(s.id); }}><History size={13} /> {s.actions}</button> : '—'}</td>
            </tr>)}</tbody></table></div>}</Card></>)}
        {tab === 'actions' && (acts.loading ? <Spinner /> : <Card flush>{!acts.data?.length ? <Empty>لا توجد إجراءات</Empty> : <div className="act-list">{acts.data.map((a) => <ActivityLine key={a.id} a={a} />)}</div>}</Card>)}
        {tab === 'attempts' && (at.loading ? <Spinner /> : <Card flush>{!at.data?.length ? <Empty /> : <div className="tscroll"><table className="t">
          <thead><tr><th>الوقت</th><th>البريد / الجوال</th><th>المستخدم</th><th>الطريقة</th><th>النتيجة</th><th>IP</th><th>الجهاز</th><th>الجلسة</th></tr></thead>
          <tbody>{at.data.map((x) => <tr key={x.id}><td className="small">{dt(x.at)}</td><td className="small" dir="ltr">{x.email}</td><td className="small">{x.user_name || '—'}<div className="tiny muted">{x.company_name}</div></td>
            <td className="small">{x.method_ar}</td><td><Chip tone={x.result === 'success' ? 'good' : 'bad'}>{x.result_ar}</Chip>{x.reason && <div className="tiny muted">{x.reason}</div>}</td>
            <td className="num small" dir="ltr">{x.ip}</td><td className="small">{x.device}<div className="tiny muted">{x.os} · {x.browser}</div></td><td className="num small">{x.session_no || '—'}</td></tr>)}</tbody></table></div>}</Card>)}
      </>}
      {open && <SessionModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
