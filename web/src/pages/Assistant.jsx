// «مساعد فيول آب»: زر «الدعم الفني» العائم، نافذة المحادثة، وسياق الصفحة (طلب/رحلة/معدة/خزان)
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Headset, X, Send, Paperclip, Download, ExternalLink, UserRound, Plus, MessagesSquare, Bot, FileText } from 'lucide-react';
import { api, useApi, navigate, auth, dt, fail, query } from '../lib.js';
import { Card, Chip, Spinner, Empty } from '../ui.jsx';
import { Title, useMe } from '../ctx.jsx';

/* ---------------- السياق المشترك ---------------- */
let ctxState = null; let openState = { open: false, threadId: null, ctx: null, nonce: 0 };
const subs = new Set(); const emit = () => subs.forEach((f) => f());
const sub = (f) => { subs.add(f); return () => subs.delete(f); };
/** تستدعيها الصفحة: {type:'trip'|'order'|'asset'|'tank', id, label} — الزر يفتح المحادثة ورقم السجل جاهز */
export function useAssistContext(c) {
  const key = c ? `${c.type}:${c.id}:${c.label}` : '';
  useEffect(() => { ctxState = c || null; emit(); return () => { if (ctxState && `${ctxState.type}:${ctxState.id}:${ctxState.label}` === key) { ctxState = null; emit(); } }; }, [key]);
}
export function openAssistant({ threadId, withContext = true } = {}) { openState = { open: true, threadId: threadId || null, ctx: withContext ? ctxState : null, nonce: openState.nonce + 1 }; emit(); }
const closeAssistant = () => { openState = { ...openState, open: false }; emit(); };

/* ---------------- رسالة ---------------- */
function Msg({ m, onAction, last }) {
  if (m.sender === 'system') return <div className="as-sys">{m.body}</div>;
  const mine = m.sender === 'user';
  return (
    <div className={'as-msg ' + m.sender}>
      {!mine && <div className="as-who">{m.sender === 'agent' ? <><UserRound size={12} /> {m.author_name} — دعم فيول آب</> : <><Bot size={12} /> مساعد فيول آب</>}</div>}
      {m.body && <div className="as-bubble">{m.body}</div>}
      {m.attachment && <a className="as-att" href={`${m.attachment.url}?token=${auth.token}`} target="_blank" rel="noreferrer"><Paperclip size={13} /> {m.attachment.name}</a>}
      {(m.cards || []).map((c, i) => (
        <div key={i} className={'as-card ' + (c.tone || '')}>
          <b>{c.title}</b>
          <dl>{c.lines.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
          {c.note && <div className="as-note">{c.note}</div>}
        </div>))}
      {(m.articles || []).map((a, i) => <div key={i} className="as-card art"><b><FileText size={13} /> {a.title}</b><div className="small">{a.body}</div>{a.link && <button className="as-link" onClick={() => onAction({ type: 'link', to: a.link })}>{a.link_label} ←</button>}</div>)}
      {(m.actions?.length > 0) && <div className="as-actions">{m.actions.map((a, i) => a.type === 'download'
        ? <a key={i} className="btn sm outline-good" href={`${a.href}?token=${auth.token}`}><Download size={13} /> {a.label}</a>
        : <button key={i} className={'btn sm' + (a.type === 'human' ? ' primary' : '')} onClick={() => onAction(a)}>{a.type === 'link' ? <ExternalLink size={13} /> : <Headset size={13} />} {a.label}</button>)}</div>}
      {last && m.suggestions?.length > 0 && <div className="as-sugg">{m.suggestions.map((s) => <button key={s} onClick={() => onAction({ type: 'say', text: s })}>{s}</button>)}</div>}
    </div>
  );
}

/* ---------------- النافذة ---------------- */
function Panel() {
  const st = useSyncExternalStore(sub, () => openState);
  const [th, setTh] = useState(null); const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [file, setFile] = useState(null);
  const box = useRef(null);
  // فتح: محادثة جديدة بالسياق، أو متابعة محادثة
  useEffect(() => {
    if (!st.open) return;
    (async () => {
      try {
        if (st.threadId) return setTh(await api('/assist/threads/' + st.threadId));
        const list = await api('/assist/threads');
        const c = st.ctx;
        const reuse = list.find((x) => (c ? x.context_type === c.type && x.context_id === c.id : true) && x.ticket_status !== 'closed' && Date.now() - new Date(x.updated_at) < 864e5);
        setTh(reuse ? await api('/assist/threads/' + reuse.id) : await api('/assist/threads', { method: 'POST', body: c ? { context_type: c.type, context_id: c.id } : {} }));
      } catch (e) { fail(e); }
    })();
  }, [st.nonce]);
  // تحديث دوري لاستقبال رد الموظف
  useEffect(() => { if (!st.open || !th) return; const t = setInterval(() => api('/assist/threads/' + th.id).then(setTh).catch(() => {}), 4000); return () => clearInterval(t); }, [st.open, th?.id]);
  useEffect(() => { box.current?.scrollTo(0, 1e6); }, [th?.messages?.length]);
  if (!st.open) return null;
  const send = async (body) => {
    if (!th || busy) return; setBusy(true);
    try {
      let r;
      if (file) { const fd = new FormData(); fd.append('file', file); if (body.text) fd.append('text', body.text); if (body.action) fd.append('action', body.action); r = await api(`/assist/threads/${th.id}/messages`, { method: 'POST', form: fd }); setFile(null); }
      else r = await api(`/assist/threads/${th.id}/messages`, { method: 'POST', body });
      setTh(r); setText('');
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const onAction = (a) => {
    if (a.type === 'link') { navigate(a.to); if (innerWidth < 860) closeAssistant(); }
    else if (a.type === 'say') send({ text: a.text });
    else if (a.type === 'human') send({ action: 'human', text: 'أبي أكلم موظف', ref_type: a.ref_type, ref_id: a.ref_id });
  };
  const newChat = async () => { try { setTh(await api('/assist/threads', { method: 'POST', body: ctxState ? { context_type: ctxState.type, context_id: ctxState.id } : {} })); } catch (e) { fail(e); } };
  return (
    <div className="as-panel" role="dialog" aria-label="مساعد فيول آب">
      <div className="as-head">
        <div className="as-avatar"><Headset size={18} /></div>
        <div className="grow"><b>مساعد فيول آب</b><div className="tiny">{th?.ticket ? `تذكرة ${th.ticket.no} · ${th.ticket.status_ar}` : 'يرد فورًا · ويحوّلك لموظف عند الحاجة'}</div></div>
        <button className="as-ic" title="محادثة جديدة" onClick={newChat}><Plus size={18} /></button>
        <button className="as-ic" title="محادثاتي وتذاكري" onClick={() => { navigate('/support'); closeAssistant(); }}><MessagesSquare size={18} /></button>
        <button className="as-ic" title="إغلاق" onClick={closeAssistant}><X size={18} /></button>
      </div>
      {th?.context_label && <div className="as-ctx">بخصوص: <b>{th.context_label}</b></div>}
      <div className="as-body" ref={box}>{!th ? <Spinner /> : th.messages.map((m, i) => <Msg key={m.id} m={m} onAction={onAction} last={i === th.messages.length - 1} />)}
        {busy && <div className="as-msg bot"><div className="as-bubble as-typing"><span /><span /><span /></div></div>}</div>
      <form className="as-input" onSubmit={(e) => { e.preventDefault(); if (text.trim() || file) send({ text }); }}>
        <label className="as-ic" title="إرفاق صورة أو PDF"><Paperclip size={18} /><input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files[0] || null)} /></label>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={file ? `مرفق: ${file.name}` : 'اكتب سؤالك… مثل: وين الصهريج؟'} aria-label="رسالتك" />
        <button className="as-send" disabled={busy || (!text.trim() && !file)} aria-label="إرسال"><Send size={17} /></button>
      </form>
    </div>
  );
}

/** الزر العائم «الدعم الفني» — في لوحة العميل والناقل */
export function AssistantWidget() {
  const me = useMe();
  const st = useSyncExternalStore(sub, () => openState);
  const [n, setN] = useState(0);
  const ok = ['client', 'carrier'].includes(me.company.type) && me.role !== 'driver' && !me.support;
  useEffect(() => { if (!ok) return; const f = () => api('/assist/unread').then((r) => setN(r.n)).catch(() => {}); f(); const t = setInterval(f, 30000); return () => clearInterval(t); }, [ok, st.open]);
  if (!ok) return null;
  return <>
    {!st.open && <button className="as-fab no-print" onClick={() => openAssistant()} aria-label="الدعم الفني"><Headset size={20} /><span>الدعم الفني</span>{n > 0 && <i className="as-badge">{n}</i>}</button>}
    <Panel />
  </>;
}

/** «محادثاتي وتذاكري» في لوحة الحساب */
export function MySupport() {
  const r = useApi('/assist/threads');
  useEffect(() => { const t = query().thread; if (t) openAssistant({ threadId: t }); }, []);
  const TONE = { new: 'info', in_progress: 'warn', waiting_customer: 'bad', closed: 'good' };
  return (
    <>
      <Title sub="محادثاتك مع مساعد فيول آب وتذاكر الدعم وحالتها">محادثاتي وتذاكر الدعم</Title>
      <div className="row toolbar"><div className="grow" /><button className="btn primary" onClick={() => openAssistant({ withContext: false })}><Headset size={15} /> محادثة جديدة</button></div>
      <Card flush>{r.loading ? <Spinner /> : !r.data.length ? <Empty>لا توجد محادثات بعد</Empty> : <div className="tscroll"><table className="t">
        <thead><tr><th>المحادثة</th><th>آخر رسالة</th><th>التذكرة</th><th>آخر تحديث</th></tr></thead>
        <tbody>{r.data.map((t) => <tr key={t.id} className="click" onClick={() => openAssistant({ threadId: t.id })} data-thread={t.id}>
          <td><b>{t.context_label || 'استفسار عام'}</b>{t.unread > 0 && <Chip tone="bad">{t.unread} رد جديد</Chip>}</td>
          <td className="small muted" style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.last_body}</td>
          <td>{t.ticket_no ? <><b className="num">{t.ticket_no}</b> <Chip tone={TONE[t.ticket_status]}>{t.ticket_status_ar}</Chip></> : <span className="muted small">مع المساعد</span>}</td>
          <td className="small">{dt(t.updated_at)}</td></tr>)}</tbody></table></div>}</Card>
    </>
  );
}
