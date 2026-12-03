// «محادثات وتذاكر الدعم» في الأدمن الرئيسي (ولموظفي الدعم حسب الشركات المسموح لهم بها)
import React, { useEffect, useRef, useState } from 'react';
import { Inbox, Send, Paperclip, ExternalLink, LogIn, Clock, AlertTriangle, CheckCircle2, Timer, UserRound, Bot } from 'lucide-react';
import { api, useApi, navigate, auth, dt, fail, toast, supportEnter, query } from '../lib.js';
import { Card, Chip, Spinner, Empty } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';
import { SupportAiPanel } from './Hub.jsx';

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
const TONE = { new: 'info', in_progress: 'warn', waiting_customer: '', closed: 'good' };
const PTONE = { urgent: 'bad', high: 'bad', normal: '', low: '' };
const mins = (m) => (m == null ? '—' : m < 60 ? `${m} دقيقة` : m < 1440 ? `${(m / 60).toFixed(1)} ساعة` : `${(m / 1440).toFixed(1)} يوم`);

function TicketView({ id, agents, onChange }) {
  const me = useMe();
  const r = useApi('/admin/tickets/' + id, [id]);
  const [text, setText] = useState(''); const [file, setFile] = useState(null); const [status, setStatus] = useState(''); const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useEffect(() => { const t = setInterval(() => r.reload(), 5000); return () => clearInterval(t); }, [id]);
  useEffect(() => { box.current?.scrollTo(0, 1e6); }, [r.data?.messages?.length]);
  if (!r.data) return <Spinner />;
  const t = r.data;
  const upd = async (body) => { try { await api(`/admin/tickets/${t.id}/update`, { method: 'POST', body }); r.reload(); onChange(); } catch (e) { fail(e); } };
  const reply = async (e) => {
    e.preventDefault(); if (!text.trim() && !file) return; setBusy(true);
    try { const fd = new FormData(); fd.append('text', text); if (status) fd.append('status', status); if (file) fd.append('file', file);
      await api(`/admin/tickets/${t.id}/reply`, { method: 'POST', form: fd }); setText(''); setFile(null); setStatus(''); r.reload(); onChange(); toast('أُرسل الرد للعميل'); }
    catch (err) { fail(err); } finally { setBusy(false); }
  };
  const openRecord = async () => {
    const o = t.open_record; if (!o) return;
    if (o.kind === 'admin') return navigate(o.to);
    try { const s = await api(`/admin/companies/${o.company_id}/support`, { method: 'POST', body: { reason: 'مراجعة مشكلة أبلغ عنها العميل', note: `تذكرة ${t.no}`, minutes: 30 } }); supportEnter(s.token, `/admin/support-inbox?t=${t.id}`, o.to); }
    catch (e) { fail(e); }
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="card" style={{ padding: 14 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <b style={{ fontSize: 18 }} className="num">{t.no}</b><Chip tone={TONE[t.status]}>{t.status_ar}</Chip><Chip tone={PTONE[t.priority]}>أولوية {t.priority_ar}</Chip><Chip>{t.category_ar}</Chip>
          {t.overdue && <Chip tone="bad"><AlertTriangle size={12} /> متأخرة</Chip>}{t.live ? <Chip tone="good">طلب محادثة مباشرة</Chip> : null}
        </div>
        <div className="grid g4 mt" style={{ gap: 10 }}>
          {[['الشركة', t.company_name], ['الفرع', t.branch_name || 'كل الفروع'], ['المستخدم', `${t.user_name}`], ['السجل المرتبط', t.ref_label ? `${t.ref_type_ar} ${t.ref_label}` : '—'],
            ['فُتحت', dt(t.created_at)], ['أول رد', t.first_response_at ? dt(t.first_response_at) : 'لم يُرد بعد'], ['الحل', t.resolved_at ? dt(t.resolved_at) : '—'], ['الموضوع', t.subject]].map(([k, v]) =>
            <div key={k}><div className="tiny muted">{k}</div><div className="small" style={{ fontWeight: 600 }}>{v}</div></div>)}
        </div>
        {t.summary && <div className="small mt" style={{ background: 'var(--surface-2)', padding: 10, borderRadius: 10 }}><b>ملخص الحالة: </b>{t.summary}</div>}
        <div className="row mt" style={{ flexWrap: 'wrap', gap: 8 }}>
          {t.open_record && <button className="btn sm primary" onClick={openRecord}>{t.open_record.kind === 'admin' ? <ExternalLink size={14} /> : <LogIn size={14} />} فتح السجل {t.ref_label}</button>}
          <label className="field" style={{ margin: 0 }}><span className="tiny">تعيين لموظف</span><select className="input" value={t.assigned_to || ''} onChange={(e) => upd({ assigned_to: e.target.value || null })} data-assign>
            <option value="">غير معيّنة</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}{a.id === me.user.id ? ' (أنا)' : ''}</option>)}</select></label>
          <label className="field" style={{ margin: 0 }}><span className="tiny">الحالة</span><select className="input" value={t.status} onChange={(e) => upd({ status: e.target.value })} data-status>
            {[['new', 'جديدة'], ['in_progress', 'قيد المعالجة'], ['waiting_customer', 'بانتظار العميل'], ['closed', 'مغلقة']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field" style={{ margin: 0 }}><span className="tiny">الأولوية</span><select className="input" value={t.priority} onChange={(e) => upd({ priority: e.target.value })}>
            {[['urgent', 'عاجلة'], ['high', 'عالية'], ['normal', 'عادية'], ['low', 'منخفضة']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
      </div>
      <Card title="المحادثة كاملة" flush>
        <div className="inbox-chat" ref={box}>{t.messages.map((m) => m.sender === 'system' ? <div key={m.id} className="as-sys">{m.body}</div> : (
          <div key={m.id} className={'ib-msg ' + m.sender}>
            <div className="tiny muted">{m.sender === 'user' ? <><UserRound size={11} /> {t.user_name}</> : m.sender === 'bot' ? <><Bot size={11} /> المساعد</> : <><UserRound size={11} /> {m.author_name} (الدعم)</>} · {dt(m.created_at)}</div>
            {m.body && <div className="ib-bubble">{m.body}</div>}
            {(m.cards || []).map((c, i) => <div key={i} className="as-card"><b>{c.title}</b><dl>{c.lines.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>{c.note && <div className="as-note">{c.note}</div>}</div>)}
            {m.attachment && <a className="as-att" href={`${m.attachment.url}?token=${auth.token}`} target="_blank" rel="noreferrer"><Paperclip size={13} /> {m.attachment.name}</a>}
          </div>))}</div>
        <SupportAiPanel id={t.id} current={t.priority} onUse={setText} onPriority={(p) => upd({ priority: p })} />
        <form className="ib-reply" onSubmit={reply}>
          <textarea className="input" rows={3} placeholder="اكتب ردك للعميل — يظهر له في نفس المحادثة" value={text} onChange={(e) => setText(e.target.value)} data-reply />
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <label className="btn sm"><Paperclip size={14} /> {file ? file.name : 'مرفق'}<input type="file" hidden accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
            <select className="input" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">الحالة بعد الرد: قيد المعالجة</option><option value="waiting_customer">بانتظار العميل</option><option value="closed">مغلقة</option></select>
            <div className="grow" /><button className="btn primary" disabled={busy || (!text.trim() && !file)}><Send size={15} /> إرسال الرد</button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export function SupportInbox() {
  const [f, setF] = useState({ status: '', company_id: '', assigned_to: '', from: '', to: '', overdue: '' });
  const qs = qsOf(f);
  const r = useApi('/admin/tickets?' + qs, [qs]);
  const agents = useApi('/admin/tickets/agents').data || [];
  const [sel, setSel] = useState(() => query().t || null);
  useEffect(() => { const t = setInterval(() => r.reload(), 15000); return () => clearInterval(t); }, [qs]);
  const d = r.data; const companies = d ? [...new Map(d.rows.map((x) => [x.company_id, x.company_name])).entries()] : [];
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <Title sub="محادثات العملاء والناقلين مع المساعد والتذاكر المحوّلة للدعم">محادثات وتذاكر الدعم</Title>
      {d && <div className="mb"><StatBar icon={Inbox} items={[['تذاكر مفتوحة', d.kpis.open], ['جديدة', d.kpis.new], ['متأخرة', d.kpis.overdue], ['متوسط أول رد', mins(d.kpis.avg_first_response_min)], ['متوسط وقت الحل', mins(d.kpis.avg_resolution_min)]]} /></div>}
      <div className="card fcard no-print"><div className="fgrid">
        <label className="field"><span>الحالة</span><select className="input" value={f.status} onChange={set('status')}><option value="">الكل</option><option value="new">جديدة</option><option value="in_progress">قيد المعالجة</option><option value="waiting_customer">بانتظار العميل</option><option value="closed">مغلقة</option></select></label>
        <label className="field"><span>الشركة</span><select className="input" value={f.company_id} onChange={set('company_id')}><option value="">كل الشركات</option>{companies.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="field"><span>الموظف</span><select className="input" value={f.assigned_to} onChange={set('assigned_to')}><option value="">الكل</option><option value="me">المعيّنة لي</option><option value="none">غير معيّنة</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="field"><span>من</span><input type="date" className="input" value={f.from} onChange={set('from')} /></label>
        <label className="field"><span>إلى</span><input type="date" className="input" value={f.to} onChange={set('to')} /></label>
        <label className="field"><span>التأخير</span><select className="input" value={f.overdue} onChange={set('overdue')}><option value="">الكل</option><option value="1">المتأخرة فقط</option></select></label>
      </div></div>
      <div className="inbox-grid">
        <Card flush>{!d ? <Spinner /> : !d.rows.length ? <Empty>لا توجد تذاكر</Empty> : <div className="ib-list">{d.rows.map((t) => (
          <button key={t.id} className={'ib-item' + (sel === t.id ? ' on' : '')} onClick={() => setSel(t.id)} data-ticket={t.no}>
            <div className="row" style={{ gap: 6 }}><b className="num">{t.no}</b><Chip tone={TONE[t.status]}>{t.status_ar}</Chip>{t.overdue && <Chip tone="bad"><Timer size={11} /> متأخرة</Chip>}{t.unread > 0 && t.status !== 'closed' && <Chip tone="bad">{t.unread} جديدة</Chip>}<div className="grow" /><span className="tiny muted">{dt(t.updated_at)}</span></div>
            <div className="small" style={{ fontWeight: 600 }}>{t.company_name}{t.branch_name ? ` · ${t.branch_name}` : ''} — {t.user_name}</div>
            <div className="small muted ellip">{t.subject}</div>
            <div className="tiny muted">{t.category_ar} · أولوية {t.priority_ar}{t.ref_label ? ` · ${t.ref_type_ar} ${t.ref_label}` : ''}{t.assignee_name ? ` · ${t.assignee_name}` : ' · غير معيّنة'}</div>
          </button>))}</div>}</Card>
        <div>{sel ? <TicketView id={sel} agents={agents} onChange={r.reload} /> : <Empty>اختر تذكرة لعرض المحادثة</Empty>}</div>
      </div>
    </>
  );
}
void Clock; void CheckCircle2; void can;
