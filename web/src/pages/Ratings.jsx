import React, { useState } from 'react';
import { Star, MessageSquareReply, ThumbsUp, ThumbsDown, Truck, CheckCircle2, AlertTriangle, Users } from 'lucide-react';
import { api, useApi, navigate, liters, dt, dOnly, fail, toast } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Kpi, Alert } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';
import { Stars } from './Booking.jsx';

export const CRITERIA = [['on_time', 'الالتزام بالموعد'], ['communication', 'التواصل'], ['documentation', 'اكتمال التوثيق'], ['safety', 'السلامة وحالة الصهريج']];
const LABEL = { 1: 'سيئ', 2: 'ضعيف', 3: 'مقبول', 4: 'جيد', 5: 'ممتاز' };

/** نموذج التقييم الموحد (صفحة الرحلة وصفحة التقييمات) */
export function RateForm({ trip, onDone, compact }) {
  const [v, setV] = useState({ on_time: 0, communication: 0, documentation: 0, safety: 0 });
  const [rehire, setRehire] = useState(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const low = Object.values(v).some((x) => x && x <= 2);
  const ready = Object.values(v).every((x) => x > 0) && rehire != null && (!low || comment.trim().length >= 5);
  const send = async () => { setBusy(true); try { await api(`/trips/${trip.id}/rating`, { method: 'POST', body: { ...v, would_rehire: rehire, comment } }); toast(`شكرًا — سُجّل تقييمك لـ${trip.carrier_name}`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <div className="stack" style={{ gap: compact ? 6 : 10 }}>
      {CRITERIA.map(([k, l]) => <div key={k} className="row rate-row"><span className="grow small">{l}</span>
        <span className="row" style={{ gap: 0, flexWrap: 'nowrap' }}>{[1, 2, 3, 4, 5].map((i) => <button key={i} type="button" className="btn ghost sm" style={{ padding: 2 }} aria-label={`${l} ${i}`} data-rate={`${k}-${i}`} onClick={() => setV({ ...v, [k]: i })}>
          <Star size={compact ? 20 : 24} fill={v[k] >= i ? '#e0a92a' : 'none'} color={v[k] >= i ? '#c28a12' : 'var(--line-2)'} /></button>)}</span>
        <span className="tiny muted" style={{ width: 40 }}>{v[k] ? LABEL[v[k]] : ''}</span></div>)}
      <div className="row"><span className="grow small">هل تتعامل معه مجددًا؟</span>
        <button type="button" className={'btn sm ' + (rehire === 1 ? 'primary' : '')} onClick={() => setRehire(1)}><ThumbsUp size={14} /> نعم</button>
        <button type="button" className={'btn sm ' + (rehire === 0 ? 'danger' : '')} onClick={() => setRehire(0)}><ThumbsDown size={14} /> لا</button></div>
      <textarea className="input" rows={compact ? 2 : 3} placeholder={low ? 'اذكر سبب التقييم المنخفض (مطلوب)' : 'تعليق (اختياري) — يظهر للناقل وفي ملفه'} value={comment} onChange={(e) => setComment(e.target.value)} />
      <button className="btn primary" disabled={!ready || busy} onClick={send}>إرسال التقييم</button>
      <div className="tiny muted">يُرسل مرة واحدة ويظهر في ملف الناقل ولدى إدارة فيول آب. للناقل حق الرد مرة واحدة.</div>
    </div>
  );
}

const CritStars = ({ r }) => <div className="crit">{CRITERIA.filter(([k]) => r[k] != null).map(([k, l]) => <span key={k} className="tiny muted">{l} <b style={{ color: 'var(--ink)' }}>{r[k]}</b></span>)}</div>;

/* ------------------------------------------------------------------ */
/* العميل: تقييم الناقلين                                               */
/* ------------------------------------------------------------------ */
export function ClientRatings() {
  const r = useApi('/ratings');
  const [tab, setTab] = useState('pending');
  const [open, setOpen] = useState(null);
  if (!r.data) return <Spinner />;
  const { stats: s, pending, given, by_carrier } = r.data;
  return (
    <>
      <Title sub="قيّم الناقل بعد كل رحلة موثقة: الموعد والتواصل والتوثيق والسلامة. تقييمك يظهر في ملفه ويساعد بقية العملاء">تقييم الناقلين</Title>
      <div className="mb"><StatBar icon={Star} items={[['بانتظار تقييمك', s.pending], ['قيّمتها', s.given], ['متوسط تقييماتك', s.avg ?? '—'], ['تقييمات منخفضة', s.low]]} /></div>
      <div className="tabs">{[['pending', `بانتظار التقييم (${s.pending})`], ['given', `تقييماتي (${s.given})`], ['carriers', `حسب الناقل (${by_carrier.length})`]].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'pending' && (pending.length ? <div className="grid g2">{pending.map((t) => (
        <div key={t.id} className="card" style={{ padding: 16 }}>
          <div className="row"><Truck size={18} color="var(--brand)" /><b className="grow">{t.carrier_name}</b><a className="small num" href={'/trips/' + t.id} onClick={(e) => { e.preventDefault(); navigate('/trips/' + t.id); }} style={{ color: 'var(--brand)' }}>{t.number}</a></div>
          <div className="small muted" style={{ margin: '6px 0 10px' }}>سُلّمت {dOnly(t.delivered_at)} · {liters(t.delivered_ml)} لتر · {t.sites} · {t.project_code}{t.plate && ` · ${t.plate} — ${t.driver_name}`}</div>
          {open === t.id ? <RateForm trip={t} compact onDone={() => { setOpen(null); r.reload(); }} /> : <button className="btn primary block" onClick={() => setOpen(t.id)}><Star size={15} /> قيّم الناقل</button>}
        </div>))}</div> : <Card><Empty>لا توجد رحلات بانتظار التقييم — شكرًا لك</Empty></Card>)}
      {tab === 'given' && <Card flush>{given.length ? <div className="tscroll"><table className="t">
        <thead><tr><th>الرحلة</th><th>الناقل</th><th>التقييم</th><th>المعايير</th><th>يتعامل مجددًا</th><th>التعليق ورد الناقل</th></tr></thead>
        <tbody>{given.map((g) => <tr key={g.trip_id}><td className="num"><b>{g.trip_number}</b><div className="tiny muted">{dOnly(g.created_at)} · {g.rated_by_name}</div></td><td>{g.carrier_name}</td>
          <td><Stars v={g.overall} size={13} /></td><td><CritStars r={g} /></td><td>{g.would_rehire == null ? '—' : g.would_rehire ? <Chip tone="good">نعم</Chip> : <Chip tone="bad">لا</Chip>}</td>
          <td className="small" style={{ whiteSpace: 'normal', maxWidth: 360 }}>{g.comment || <span className="muted">بلا تعليق</span>}{g.reply && <div className="reply"><MessageSquareReply size={13} /> <b>رد الناقل:</b> {g.reply}</div>}</td></tr>)}</tbody></table></div> : <Empty>لم تقيّم أي رحلة بعد</Empty>}</Card>}
      {tab === 'carriers' && <Card flush>{by_carrier.length ? <table className="t"><thead><tr><th>الناقل</th><th>تقييماتك</th><th>متوسطك</th><th>متوسطه على فيول آب</th><th>تتعامل معه مجددًا</th><th>منخفضة</th></tr></thead>
        <tbody>{by_carrier.map((c) => <tr key={c.carrier_id} className="click" onClick={() => navigate('/carriers/' + c.carrier_id)}><td><b>{c.carrier_name}</b></td><td className="num">{c.count}</td><td><Stars v={c.avg} size={13} /></td>
          <td><Stars v={c.platform.overall} count={c.platform.count} size={12} /></td><td className="num">{c.rehire_pct == null ? '—' : c.rehire_pct + '٪'}</td><td className="num" style={{ color: c.low ? 'var(--bad)' : undefined }}>{c.low}</td></tr>)}</tbody></table> : <Empty />}</Card>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* الناقل: تقييمات العملاء                                              */
/* ------------------------------------------------------------------ */
export function CarrierRatings() {
  const me = useMe();
  const r = useApi('/carrier/ratings');
  const [reply, setReply] = useState(null);
  const [f, setF] = useState('');
  if (!r.data) return <Spinner />;
  const { summary: s, distribution, by_driver, trend, rows } = r.data;
  const list = rows.filter((x) => !f || (f === 'low' ? x.low : f === 'unanswered' ? !x.reply : true));
  const maxD = Math.max(1, ...distribution.map((d) => d.count));
  const send = async (e) => { e.preventDefault(); try { await api(`/carrier/ratings/${reply.trip_id}/reply`, { method: 'POST', body: { reply: new FormData(e.target).get('reply') } }); toast('أُرسل الرد للعميل'); setReply(null); r.reload(); } catch (err) { fail(err); } };
  return (
    <>
      <Title sub="ما يقوله العملاء عن رحلاتك بعد التسليم. ردّك يظهر بجانب التقييم">تقييمات العملاء</Title>
      <div className="grid g4 mb">
        <Kpi icon={Star} tone="warn" label="التقييم العام" value={s.overall ?? '—'} unit={s.overall ? 'من 5' : ''} foot={`${s.count} تقييم`} />
        <Kpi icon={ThumbsUp} tone="good" label="يتعاملون معك مجددًا" value={s.rehire_pct == null ? '—' : s.rehire_pct + '٪'} />
        <Kpi icon={AlertTriangle} tone={r.data.unanswered_low ? 'bad' : undefined} label="منخفضة بلا رد" value={r.data.unanswered_low} onClick={() => setF('low')} />
        <Kpi icon={CheckCircle2} label="الالتزام بالموعد" value={s.on_time ?? '—'} foot={`تواصل ${s.communication ?? '—'} · توثيق ${s.documentation ?? '—'} · سلامة ${s.safety ?? '—'}`} />
      </div>
      <div className="grid g3 mb">
        <Card title="توزيع التقييمات">{distribution.map((d) => <div key={d.stars} className="row small" style={{ flexWrap: 'nowrap', marginBottom: 6 }}><span style={{ width: 52 }}>{d.stars} نجوم</span>
          <div className="grow" style={{ background: 'var(--surface-2)', borderRadius: 6, height: 10 }}><div style={{ width: `${(d.count / maxD) * 100}%`, height: '100%', borderRadius: 6, background: d.stars >= 4 ? 'var(--good)' : d.stars === 3 ? 'var(--warn)' : 'var(--bad)' }} /></div><b className="num" style={{ width: 24 }}>{d.count}</b></div>)}</Card>
        <Card title="الاتجاه">{trend.map((t) => <div key={t.label} className="row small mb" style={{ marginBottom: 8 }}><span className="grow">{t.label}</span><span className="muted">{t.count} تقييم</span><b className="num">{t.avg ?? '—'}</b></div>)}</Card>
        <Card title="حسب السائق">{by_driver.length ? by_driver.map((d) => <div key={d.driver_name} className="row small" style={{ marginBottom: 6 }}><Users size={13} /><span className="grow">{d.driver_name}</span><span className="muted">{d.count}</span><Stars v={d.avg} size={11} /></div>) : <Empty />}</Card>
      </div>
      <div className="row mb">{[['', 'الكل'], ['low', 'المنخفضة'], ['unanswered', 'بلا رد']].map(([k, l]) => <button key={k} className={'btn sm ' + (f === k ? 'primary' : '')} onClick={() => setF(k)}>{l}</button>)}</div>
      <Card flush>{list.length ? <div className="tscroll"><table className="t">
        <thead><tr><th>الرحلة</th><th>العميل</th><th>التقييم</th><th>المعايير</th><th>يتعامل مجددًا</th><th>التعليق والرد</th><th></th></tr></thead>
        <tbody>{list.map((x) => <tr key={x.trip_id}><td className="num"><b>{x.trip_number}</b><div className="tiny muted">{dOnly(x.created_at)}{x.driver_name && ` · ${x.driver_name}`}</div></td><td>{x.client_name}</td>
          <td><Stars v={x.overall} size={13} /></td><td><CritStars r={x} /></td><td>{x.would_rehire == null ? '—' : x.would_rehire ? <Chip tone="good">نعم</Chip> : <Chip tone="bad">لا</Chip>}</td>
          <td className="small" style={{ whiteSpace: 'normal', maxWidth: 360 }}>{x.comment || <span className="muted">بلا تعليق</span>}{x.reply && <div className="reply"><MessageSquareReply size={13} /> <b>ردك:</b> {x.reply} <span className="tiny muted">· {x.reply_by_name}</span></div>}</td>
          <td>{!x.reply && can(me, 'carrier.dispatch') && <button className="btn sm" onClick={() => setReply(x)}><MessageSquareReply size={14} /> رد</button>}</td></tr>)}</tbody></table></div> : <Empty>لا توجد تقييمات</Empty>}</Card>
      {reply && <Modal title={`الرد على تقييم ${reply.client_name} — ${reply.trip_number}`} onClose={() => setReply(null)}><form className="stack" onSubmit={send}>
        <div className="small"><Stars v={reply.overall} size={13} /> {reply.comment && <>— «{reply.comment}»</>}</div>
        <textarea name="reply" className="input" rows={4} minLength={5} maxLength={600} required placeholder="اشكر العميل أو وضّح ما حدث وما ستفعله لتحسين الخدمة" />
        <Alert tone="info">الرد يُرسل مرة واحدة ويظهر للعميل بجانب تقييمه.</Alert>
        <button className="btn primary">إرسال الرد</button></form></Modal>}
    </>
  );
}
