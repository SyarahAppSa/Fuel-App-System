import React, { useState } from 'react';
import { Printer, Check, X, UserCheck, Link2, Ban, Camera, MapPin, Truck, AlertTriangle } from 'lucide-react';
import { api, useApi, navigate, liters, sar, dt, ago, fail, toast, query, auth, PRODUCTS, TRIP_TONE, EXC_TYPE } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert, Steps } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { Stars } from './Booking.jsx';
import { SlotPicker } from './Operations.jsx';
import { BookingPanel } from './Accounts.jsx';
import { Repeat, Star as StarI, Navigation, Clock } from 'lucide-react';

function CounterModal({ trip, onClose, onDone }) {
  const single = (trip.sibling_trips?.length || 1) === 1 && trip.stops.length === 1;
  const submit = async (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); for (const k of Object.keys(b)) if (b[k] === '') delete b[k];
    try { await api(`/carrier/trips/${trip.id}/counter`, { method: 'POST', body: b }); toast('أُرسل العرض البديل للعميل — القرار له'); onDone(); } catch (err) { fail(err); } };
  return <Modal title="اقتراح عرض بديل" onClose={onClose}><form className="stack" onSubmit={submit}>
    <Alert tone="info">اقترح موعدًا آخر أو سعة أقل مع سعر النقل. لا يتغير شيء قبل موافقة العميل.</Alert>
    <div className="grid g3"><Field label="الموعد المقترح"><input type="date" name="date" className="input" /></Field><Field label="من"><input type="time" name="window_start" className="input" /></Field><Field label="إلى"><input type="time" name="window_end" className="input" /></Field></div>
    {single && <Field label="سعة أقل (لتر)" hint={`المطلوب ${liters(trip.quantity_ml)} لتر`}><input type="number" name="liters" className="input" /></Field>}
    <Field label="سعر النقل (ر.س قبل الخدمة والضريبة)"><input type="number" step="0.01" name="price_sar" className="input" required /></Field>
    <Field label="ملاحظة للعميل"><input name="note" className="input" /></Field>
    <button className="btn primary">إرسال العرض البديل</button></form></Modal>;
}

function RatingCard({ trip, onDone }) {
  const [v, setV] = useState({ on_time: 0, communication: 0, documentation: 0 });
  const [comment, setComment] = useState('');
  const send = async () => { try { await api(`/trips/${trip.id}/rating`, { method: 'POST', body: { ...v, comment } }); toast('شكرًا — سُجّل التقييم في ملف الناقل'); onDone(); } catch (e) { fail(e); } };
  return <Card title={`قيّم ${trip.carrier_name}`} icon={<StarI size={17} color="#c28a12" />}>
    {[['on_time', 'الالتزام بالموعد'], ['communication', 'التواصل'], ['documentation', 'اكتمال التوثيق']].map(([k, l]) => <div key={k} className="row mb"><span className="grow small">{l}</span>
      {[1, 2, 3, 4, 5].map((i) => <button key={i} type="button" className="btn ghost sm" style={{ padding: 2 }} aria-label={`${l} ${i}`} data-rate={`${k}-${i}`} onClick={() => setV({ ...v, [k]: i })}><StarI size={22} fill={v[k] >= i ? '#e0a92a' : 'none'} color={v[k] >= i ? '#c28a12' : 'var(--line-2)'} /></button>)}</div>)}
    <input className="input mb" placeholder="تعليق (اختياري)" value={comment} onChange={(e) => setComment(e.target.value)} />
    <button className="btn primary block" disabled={!v.on_time || !v.communication || !v.documentation} onClick={send}>إرسال التقييم</button>
    <div className="tiny muted mt">التقييم متاح مرة واحدة بعد التسليم وتأكيد المستلم.</div></Card>;
}

export function SiteAccess({ s }) {
  const pin = s.gate_lat ? `https://www.google.com/maps/dir/?api=1&destination=${s.gate_lat},${s.gate_lng}` : null;
  if (!pin && !s.receiving_hours && !s.access_notes) return null;
  return <div className="card" style={{ padding: 12, background: 'var(--surface-2)', marginBottom: 10 }}>
    <div className="row small" style={{ fontWeight: 700 }}><MapPin size={14} /> بطاقة دخول الموقع<div className="grow" />{s.access_updated_at && <span className="tiny muted">آخر تحديث {dt(s.access_updated_at)}</span>}</div>
    <div className="row small mt" style={{ gap: 8 }}>{pin && <a className="btn sm primary" href={pin} target="_blank" rel="noreferrer"><Navigation size={14} /> الملاحة لبوابة الموقع</a>}
      {s.receiving_hours && <Chip tone="info"><Clock size={12} /> الاستلام {s.receiving_hours}{s.receiving_days ? ` · ${s.receiving_days}` : ''}</Chip>}</div>
    {s.access_notes && <div className="small mt">{s.access_notes}</div>}</div>;
}

const FLOW = [['assigned', 'مسندة'], ['to_loading', 'للتحميل'], ['at_loading', 'عند التحميل'], ['loaded', 'تم التحميل'], ['to_delivery', 'للتسليم'], ['at_site', 'في الموقع'], ['delivered', 'تم التسليم'], ['closed', 'مغلقة']];
const ORDER = ['awaiting_acceptance', 'awaiting_assignment', ...FLOW.map((f) => f[0])];
export const PHOTO = { before_loading: 'قبل التحميل', after_loading: 'بعد التحميل', before_unloading: 'قبل التفريغ', after_unloading: 'بعد التفريغ' };

export function TripList() {
  const me = useMe();
  const q0 = query();
  const [status, setStatus] = useState(q0.status || '');
  const isCarrier = me.company.type === 'carrier';
  const r = useApi('/trips' + (status ? '?status=' + status : ''), [status]);
  const groups = isCarrier
    ? [['', 'الكل'], ['awaiting_acceptance', 'طلبات جديدة'], ['awaiting_assignment', 'بانتظار الإسناد'], ['assigned,to_loading,at_loading,loaded,to_delivery,at_site,on_hold', 'قيد التنفيذ'], ['delivered,under_review,closed', 'منفذة']]
    : [['', 'الكل'], ['awaiting_acceptance,awaiting_assignment', 'بانتظار الناقل'], ['assigned,to_loading,at_loading,loaded,to_delivery,at_site,on_hold', 'قيد التنفيذ'], ['delivered', 'بانتظار تأكيد الاستلام'], ['under_review', 'بانتظار المراجعة'], ['closed', 'مغلقة'], ['cancelled,rejected', 'ملغاة/مرفوضة']];
  return (
    <>
      <Title sub={isCarrier ? 'اقبل الطلبات وأسند المركبة والسائق' : 'كل رحلات النقل وحالتها'}>{isCarrier ? 'الطلبات والرحلات' : me.role === 'site_receiver' ? 'رحلات موقعي' : 'الرحلات'}</Title>
      <div className="tabs">{groups.map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
      <Card flush>
        {r.loading ? <Spinner /> : !r.data?.length ? <Empty>لا توجد رحلات</Empty> : (
          <div className="tscroll"><table className="t">
            <thead><tr><th>الرحلة</th><th>الحالة</th><th>{isCarrier ? 'العميل' : 'الناقل'}</th><th>المسار</th><th>الكمية</th><th>الموعد</th><th>المركبة / السائق</th>{r.data[0].transport_halalas !== undefined && <th>الأجرة</th>}</tr></thead>
            <tbody>{r.data.map((t) => (
              <tr key={t.id} className="click" onClick={() => navigate('/trips/' + t.id)}>
                <td><b className="num">{t.number}</b><div className="tiny muted">{t.order_number}{t.project_name ? ' · ' + t.project_name : ''}</div></td>
                <td><Chip tone={TRIP_TONE[t.status]}>{t.status_ar}</Chip>{t.status === 'awaiting_acceptance' && t.accept_deadline && <div className="tiny muted">مهلة القبول {ago(t.accept_deadline).replace('قبل', 'منذ')}</div>}</td>
                <td>{isCarrier ? t.client_name : <>{t.carrier_name}{t.offer_status && t.status === 'awaiting_acceptance' || t.order_status === 'rejected' ? <div><Chip tone={{ pending: 'warn', rejected: 'bad', expired: 'bad', accepted: 'good' }[t.offer_status]}>{{ pending: 'بانتظار رده', rejected: 'اعتذر', expired: 'انتهت مهلته', accepted: 'قبل' }[t.offer_status]}</Chip></div> : null}</>}</td>
                <td className="small">{t.loading_point_name} ← {t.sites}<div className="tiny muted">{t.modes?.includes('direct') ? 'تزويد مباشر' : 'إلى خزان'}</div></td>
                <td><span className="num">{liters(t.quantity_ml)}</span> لتر<div className="tiny muted">{PRODUCTS[t.product]}</div></td>
                <td className="small">{dt(t.window_start)}</td>
                <td className="small">{t.plate ? <><span>{t.plate}</span><div className="tiny muted">{t.driver_name}</div></> : <span className="muted">—</span>}</td>
                {t.transport_halalas !== undefined && <td className="num">{sar(t.transport_halalas)}</td>}
              </tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </>
  );
}

function AssignModal({ trip, onClose, onDone }) {
  const c = useApi(`/carrier/trips/${trip.id}/candidates`);
  const [v, setV] = useState({ vehicle_id: trip.vehicle_id || '', driver_id: trip.driver_id || '' });
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api(`/carrier/trips/${trip.id}/assign`, { method: 'POST', body: v }); toast('تم الإسناد'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <Modal title={`إسناد ${trip.number}`} onClose={onClose} wide footer={<><button className="btn primary" disabled={busy || !v.vehicle_id || !v.driver_id} onClick={save}>تأكيد الإسناد</button><button className="btn" onClick={onClose}>إلغاء</button></>}>
      {c.loading ? <Spinner /> : (
        <div className="grid g2">
          <div><h4 style={{ marginBottom: 8 }}>المركبة</h4><div className="stack" style={{ gap: 6 }}>{c.data.vehicles.map((x) => (
            <label key={x.id} className="acct" style={{ opacity: x.eligible ? 1 : 0.55 }}><input type="radio" disabled={!x.eligible} checked={v.vehicle_id === x.id} onChange={() => setV({ ...v, vehicle_id: x.id })} />
              <div><b>{x.plate}</b> <span className="small muted">{liters(x.capacity_ml)} لتر</span>{!x.eligible && <div className="tiny" style={{ color: 'var(--bad)' }}>{x.reasons.join('، ')}</div>}</div></label>))}</div></div>
          <div><h4 style={{ marginBottom: 8 }}>السائق</h4><div className="stack" style={{ gap: 6 }}>{c.data.drivers.map((x) => (
            <label key={x.id} className="acct" style={{ opacity: x.eligible ? 1 : 0.55 }}><input type="radio" disabled={!x.eligible} checked={v.driver_id === x.id} onChange={() => setV({ ...v, driver_id: x.id })} />
              <div><b>{x.name}</b> <span className="small muted">{x.phone}</span>{!x.eligible && <div className="tiny" style={{ color: 'var(--bad)' }}>{x.reasons.join('، ')}</div>}</div></label>))}</div></div>
        </div>
      )}
      <div className="small muted mt">يتحقق النظام من السعة والمنتج وصلاحية الوثائق والرخصة والتداخل مع رحلات أخرى لحظة التأكيد.</div>
    </Modal>
  );
}

function ConfirmModal({ trip, stop, onClose, onDone }) {
  const [ack, setAck] = useState('confirmed'); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api(`/trips/${trip.id}/stops/${stop.id}/confirm`, { method: 'POST', body: { ack, note } }); toast(ack === 'confirmed' ? 'تم تأكيد الاستلام وتسجيله في المخزون' : 'سُجّل الاعتراض وأحيل للمراجعة'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <Modal title={`تأكيد استلام — ${stop.site_name}`} onClose={onClose} footer={<><button className={'btn ' + (ack === 'confirmed' ? 'primary' : 'danger')} disabled={busy} onClick={save}>{ack === 'confirmed' ? 'تأكيد الاستلام' : 'تسجيل الاعتراض'}</button><button className="btn" onClick={onClose}>إلغاء</button></>}>
      <dl className="kv mb"><dt>المحملة في الرحلة</dt><dd className="num">{liters(trip.loaded_ml)} لتر</dd><dt>المسلّمة حسب السائق</dt><dd className="num">{liters(stop.delivered_ml)} لتر ({stop.measure_method})</dd>
        <dt>الوجهة</dt><dd>{stop.mode === 'tank' ? `خزان ${stop.tank_code}` : 'دفعة تزويد مباشر'}</dd></dl>
      <div className="row mb"><label className="row"><input type="radio" checked={ack === 'confirmed'} onChange={() => setAck('confirmed')} /> الكمية مطابقة</label><label className="row"><input type="radio" checked={ack === 'disputed'} onChange={() => setAck('disputed')} /> يوجد فرق / اعتراض</label></div>
      <Field label={ack === 'disputed' ? 'سبب الاعتراض والكمية المستلمة فعليًا (إلزامي)' : 'ملاحظة (اختياري)'}><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  );
}

export function TripDetail({ id }) {
  const me = useMe();
  const r = useApi('/trips/' + id);
  React.useEffect(() => { if (r.data && location.hash === '#order') setTimeout(() => { const el = document.getElementById('order'); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.firstChild.style.boxShadow = '0 0 0 3px var(--brand)'; } }, 150); }, [r.data]);
  const [modal, setModal] = useState(null);
  const t = r.data;
  if (r.error) return <Empty>{r.error.message}</Empty>;
  if (!t) return <Spinner />;
  const isCarrier = me.company.type === 'carrier';
  const isClient = me.company.type === 'client';
  const isDriverView = me.role === 'driver';
  const act = async (path, body, msg) => { try { await api(path, { method: 'POST', body }); toast(msg); r.reload(); } catch (e) { fail(e); } };
  const idx = t.status === 'under_review' ? ORDER.indexOf('delivered') + 0.5 : ORDER.indexOf(t.status);
  const done = FLOW.map((f) => f[0]).filter((k) => t.status === 'closed' || ORDER.indexOf(k) < idx);
  const loadPhotos = t.photos.filter((p) => !p.stop_id);
  const photoCard = (kind, stopId) => {
    const p = t.photos.find((x) => x.kind === kind && (stopId ? x.stop_id === stopId : !x.stop_id));
    return (
      <div className="photo" key={kind + (stopId || '')}>
        {p ? <a href={`/api/files/${p.file_id}?token=${auth.token}`} target="_blank" rel="noreferrer"><img src={`/api/files/${p.file_id}?token=${auth.token}`} alt={PHOTO[kind]} loading="lazy" /></a> : <div className="ph"><Camera size={18} /><br />لم تُرفع</div>}
        <div className="cap"><b>{PHOTO[kind]}</b>{p && <div className="tiny muted">التقاط {dt(p.captured_at)} · خادم {dt(p.received_at)}{p.lat ? <><br /><MapPin size={10} /> {p.lat.toFixed(4)}, {p.lng.toFixed(4)}</> : null}</div>}</div>
      </div>
    );
  };
  return (
    <>
      <Title sub={`${t.order_number} · ${isCarrier ? t.client_name : t.carrier_name}`}>رحلة {t.number}</Title>
      <div className="row mb">
        <Chip tone={TRIP_TONE[t.status]}>{t.status_ar}</Chip>
        {t.status === 'awaiting_acceptance' && <span className="small muted">مهلة القبول حتى {dt(t.accept_deadline)}</span>}
        <div className="grow" />
        {isCarrier && t.status === 'awaiting_acceptance' && can(me, 'carrier.dispatch') && <>
          <button className="btn primary" onClick={() => act(`/carrier/trips/${t.id}/accept`, {}, 'تم قبول الرحلة')}><Check size={16} /> قبول</button>
          <button className="btn" onClick={() => setModal({ type: 'counter' })}><Repeat size={16} /> عرض بديل</button>
          <button className="btn danger" onClick={() => { const reason = prompt('سبب الرفض'); if (reason) act(`/carrier/trips/${t.id}/reject`, { reason }, 'تم الرفض'); }}><X size={16} /> رفض</button></>}
        {isCarrier && ['awaiting_assignment', 'assigned'].includes(t.status) && <button className="btn primary" onClick={() => setModal({ type: 'assign' })}><UserCheck size={16} /> {t.vehicle_id ? 'إعادة الإسناد' : 'إسناد مركبة وسائق'}</button>}
        {isClient && can(me, 'order.create') && ['awaiting_acceptance', 'awaiting_assignment', 'assigned'].includes(t.status) &&
          <button className="btn danger" onClick={() => { const reason = prompt('سبب الإلغاء'); if (reason) act(`/trips/${t.id}/cancel`, { reason }, 'أُلغيت الرحلة وحُرر الحجز'); }}><Ban size={16} /> إلغاء</button>}
        {!isDriverView && <button className="btn" onClick={() => navigate(`/trips/${t.id}/chain`)}><Link2 size={16} /> سجل الشحنة</button>}
        <a className="btn" href={`/api/trips/${t.id}/report?token=${auth.token}`} target="_blank" rel="noreferrer"><Printer size={16} /> تقرير التوثيق (PDF)</a>
      </div>
      {!['cancelled', 'rejected'].includes(t.status) && <div className="card mb" style={{ padding: '16px 16px 10px' }}><Steps steps={FLOW.map(([key, label]) => ({ key, label }))} current={t.status} done={done} /></div>}
      {t.needs_carrier && <div className="mb"><Alert tone="bad"><div className="row"><span className="grow"><b>{t.offers.find((f) => f.status === 'rejected' && f.carrier_id === t.carrier_id) ? `اعتذر ${t.carrier_name} عن الطلب` : `انتهت مهلة رد ${t.carrier_name}`}</b>{t.offers.find((f) => f.carrier_id === t.carrier_id)?.reason ? ` — ${t.offers.find((f) => f.carrier_id === t.carrier_id).reason}` : ''}. يمكنك إرسال الطلب نفسه لناقل آخر.</span>
        {can(me, 'order.create') && <button className="btn primary" onClick={() => navigate('/orders/new?reoffer=' + t.order_id)}>اختر ناقلًا آخر</button>}</div></Alert></div>}
      {isClient && !t.needs_carrier && t.status === 'awaiting_acceptance' && <div className="mb"><Alert tone="info">أُرسل الطلب إلى <b>{t.carrier_name}</b> وحده — بانتظار رده حتى {dt(t.offers.find((f) => f.carrier_id === t.carrier_id && f.status === 'pending')?.deadline || t.accept_deadline)}.</Alert></div>}
      {(isClient || isCarrier) && <BookingPanel trip={t} onDone={r.reload} />}
      {t.counter && t.counter.status === 'pending' && <div className="mb"><Alert tone="warn"><div className="row"><span className="grow"><b>عرض بديل من {t.counter.carrier_name}:</b>{' '}
        {[t.counter.proposed_date && `موعد ${t.counter.proposed_date}${t.counter.window_start ? ` ${t.counter.window_start}–${t.counter.window_end}` : ''}`, t.counter.proposed_ml && `سعة ${liters(t.counter.proposed_ml)} لتر بدل ${liters(t.quantity_ml)}`, `أجرة ${sar(t.counter.price_halalas)} ر.س قبل الخدمة والضريبة`].filter(Boolean).join(' · ')}
        {t.counter.note && <span className="muted"> — {t.counter.note}</span>}{isCarrier && <span className="muted"> — بانتظار قرار العميل</span>}</span>
        {isClient && can(me, 'order.create') && <><button className="btn primary" onClick={() => act(`/counters/${t.counter.id}/accept`, {}, 'قُبل العرض البديل — الرحلة بانتظار الإسناد')}><Check size={16} /> قبول البديل</button>
          <button className="btn" onClick={() => act(`/counters/${t.counter.id}/decline`, {}, 'رُفض العرض البديل')}>رفض</button></>}</div></Alert></div>}
      {t.counter && t.counter.status !== 'pending' && <div className="mb"><Alert tone={t.counter.status === 'accepted' ? 'good' : 'info'}>العرض البديل من {t.counter.carrier_name}: {t.counter.status === 'accepted' ? 'قبله العميل' : 'رفضه العميل'} · {dt(t.counter.decided_at)}</Alert></div>}
      {t.status === 'under_review' && <Alert tone="bad">الرحلة بانتظار المراجعة: {t.exceptions.filter((e) => e.status === 'open').map((e) => e.title).join('، ')} — <a href="/approvals" onClick={(e) => { e.preventDefault(); navigate('/approvals'); }} style={{ textDecoration: 'underline' }}>الموافقات</a></Alert>}
      {t.missing_proofs.length > 0 && ['delivered', 'under_review', 'closed'].includes(t.status) && <Alert tone="warn">إثباتات ناقصة: {t.missing_proofs.map((m) => PHOTO[m.kind] + (m.seq ? ` (نقطة ${m.seq})` : '')).join('، ')}</Alert>}

      <div className="grid g-main mt">
        <div className="stack">
          <Card title="الكميات والتنفيذ">
            <div className="grid g3">
              <dl className="kv"><dt>المنتج</dt><dd>{PRODUCTS[t.product]}</dd><dt>المطلوبة</dt><dd className="num">{liters(t.quantity_ml)} لتر</dd><dt>المحملة</dt><dd><span className="num">{liters(t.loaded_ml)}</span> {t.load_measure_method && <span className="tiny muted">({t.load_measure_method})</span>}</dd></dl>
              <dl className="kv"><dt>التحميل</dt><dd>{t.loading_point_name}</dd><dt>النافذة</dt><dd className="small">{dt(t.window_start)} – {dt(t.window_end, { day: undefined, month: undefined })}</dd><dt>المستند</dt><dd>{t.doc_number ? (t.doc_file_id ? <a href={`/api/files/${t.doc_file_id}?token=${auth.token}`} target="_blank" rel="noreferrer" style={{ color: 'var(--brand-2)' }} className="num">{t.doc_number}</a> : <span className="num">{t.doc_number}</span>) : <span className="muted small">يظهر بعد القبول</span>}</dd></dl>
              <dl className="kv"><dt>الناقل</dt><dd>{t.carrier_name}</dd><dt>المركبة</dt><dd>{t.plate || '—'}</dd><dt>السائق</dt><dd>{t.driver_name || '—'} <span className="tiny muted">{t.driver_phone}</span></dd></dl>
            </div>
          </Card>
          <Card title="صور التحميل" icon={<Camera size={17} />}><div className="photos" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>{photoCard('before_loading')}{photoCard('after_loading')}</div></Card>
          {t.stops.map((s) => (
            <Card key={s.id} title={`نقطة التسليم ${s.seq}: ${s.site_name}`} icon={<MapPin size={17} />}
              actions={<>
                <Chip tone={s.mode === 'direct' ? 'brand' : 'info'}>{s.mode === 'direct' ? 'تزويد مباشر' : `خزان ${s.tank_code || ''}`}</Chip>
                <Chip tone={{ confirmed: 'good', disputed: 'bad', delivered: 'warn' }[s.status]}>{{ pending: 'لم يصل', arrived: 'وصل', delivered: 'بانتظار التأكيد', confirmed: 'مؤكد', disputed: 'معترض' }[s.status]}</Chip>
              </>}>
              {(isCarrier || isClient) && s.receiver_name && <SiteAccess s={s} />}
              {((isClient && can(me, 'order.create', 'receipt.confirm', 'org.manage')) || (isCarrier && t.carrier_id === me.company.id && t.status !== 'awaiting_acceptance')) && !s.delivered_ml && ['awaiting_assignment', 'assigned', 'to_loading', 'at_loading', 'loaded', 'to_delivery'].includes(t.status) && <SlotPicker trip={t} stop={s} onDone={r.reload} />}
              {s.slot_start && (s.delivered_ml || !['awaiting_assignment', 'assigned', 'to_loading', 'at_loading', 'loaded', 'to_delivery'].includes(t.status)) && <div className="small mb"><Chip tone="info">موعد الدخول {dt(s.slot_start)}</Chip></div>}
              <div className="grid g2 mb">
                <dl className="kv"><dt>المطلوبة</dt><dd className="num">{liters(s.requested_ml)} لتر</dd><dt>المسلّمة</dt><dd><span className="num">{liters(s.delivered_ml)}</span> {s.measure_method && <span className="tiny muted">({s.measure_method})</span>}</dd>{s.returned_ml ? <><dt>المرتجعة</dt><dd className="num">{liters(s.returned_ml)}</dd></> : null}</dl>
                <dl className="kv"><dt>المستلم</dt><dd>{s.receiver_name || <span className="muted small">يظهر بعد القبول</span>} <span className="tiny muted">{s.receiver_phone}</span></dd>
                  {s.receiver_ack && <><dt>التأكيد</dt><dd className="small">{s.receiver_ack === 'confirmed' ? 'مؤكد' : 'معترض'} — {s.receiver_ack_by} · {dt(s.receiver_ack_at)}{s.receiver_note && <div className="muted">{s.receiver_note}</div>}</dd></>}</dl>
              </div>
              <div className="photos" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>{photoCard('before_unloading', s.id)}{photoCard('after_unloading', s.id)}</div>
              {isClient && s.status === 'delivered' && can(me, 'receipt.confirm') && <div className="row mt"><button className="btn primary" onClick={() => setModal({ type: 'confirm', stop: s })}><Check size={16} /> تأكيد الاستلام أو تسجيل فرق</button></div>}
              {isClient && s.receipt_token && ['pending', 'arrived', 'delivered'].includes(s.status) && can(me, 'order.create') && (
                <div className="row mt small"><Link2 size={14} /> رابط محدود لمستلم الموقع:
                  <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(location.origin + '/r/' + s.receipt_token); toast('نُسخ الرابط'); }}>نسخ</button>
                  <a className="btn sm ghost" href={'/r/' + s.receipt_token} target="_blank" rel="noreferrer">فتح</a></div>)}
            </Card>
          ))}
        </div>
        <div className="stack">
          {isClient && t.can_rate && <RatingCard trip={t} onDone={r.reload} />}
          {t.rating && <Card title="تقييم الرحلة"><div className="grid g3">{[['الموعد', t.rating.on_time], ['التواصل', t.rating.communication], ['التوثيق', t.rating.documentation]].map(([l, v]) => <div key={l}><div className="tiny muted">{l}</div><Stars v={v} size={12} /></div>)}</div>{t.rating.comment && <div className="small mt">«{t.rating.comment}»</div>}</Card>}
          <div id="order"><Card title={`الطلب الأصلي ${t.order_number}`}>
            <dl className="kv"><dt>أنشأه</dt><dd>{t.order_created_by || '—'}</dd><dt>وقت الطلب</dt><dd>{dt(t.order_created_at)}</dd>
              <dt>الكمية المطلوبة</dt><dd className="num">{liters(t.quantity_ml)} لتر</dd><dt>المشروع</dt><dd>{t.project_name || '—'}</dd>
              <dt>مستند أرامكو</dt><dd className="num">{t.doc_number || '—'}</dd><dt>نقطة التحميل</dt><dd>{t.loading_point_name}</dd>
              <dt>أساس السعر</dt><dd>{t.package_number ? <Chip tone="brand">باقة {t.package_number}</Chip> : t.contract_number ? <Chip tone="info">عقد {t.contract_number}</Chip> : 'سعر السوق المنشور'}{t.reservation_number && <> <Chip>حجز سعة {t.reservation_number}</Chip></>}</dd></dl>
          </Card></div>
          {t.price && (
            <Card title="السعر المتفق عليه">
              <dl className="kv"><dt>أجرة النقل</dt><dd className="num">{sar(t.price.base_halalas)} ر.س</dd><dt>رسوم خدمة فيول آب</dt><dd className="num">{sar(t.price.platform_fee_halalas)}</dd>
                <dt>ض.ق.م</dt><dd className="num">{sar(t.price.vat_halalas)}</dd><dt>الإجمالي</dt><dd className="num" style={{ fontSize: 17 }}>{sar(t.price.total_halalas)} ر.س</dd>
                <dt>الإلغاء</dt><dd className="small">{sar(t.price.terms.cancel_fee_halalas)} ر.س بعد القبول</dd><dt>الانتظار</dt><dd className="small">{sar(t.price.terms.waiting_fee_halalas_per_hour)}/ساعة بعد {t.price.terms.free_waiting_hours} س</dd>
                {t.fuel_price_halalas_per_l != null && <><dt>سعر لتر الوقود</dt><dd className="num">{sar(t.fuel_price_halalas_per_l)}</dd></>}</dl>
              <div className="tiny muted mt">نسخة محفوظة في {dt(t.price.snapshot_at)}</div>
            </Card>
          )}
          {t.sibling_trips?.length > 1 && <Card title={`رحلات نفس الطلب (${t.sibling_trips.length})`}><div className="row">{t.sibling_trips.map((x) => <button key={x.id} className={'chip ' + (x.id === t.id ? 'dark' : '')} style={{ cursor: 'pointer' }} onClick={() => navigate('/trips/' + x.id)}>{x.number} · {x.status_ar}</button>)}</div></Card>}
          {t.offers?.length > 0 && <Card title={`الناقلون الذين وصلهم الطلب (${t.offers.length})`}>{t.offers.map((f) => <div key={f.id} className="small mb"><b>{f.carrier_name}</b> <Chip tone={{ accepted: 'good', rejected: 'bad', expired: 'bad', pending: 'warn' }[f.status]}>{{ pending: 'بانتظار الرد', accepted: 'قبل', rejected: 'رفض', withdrawn: 'قبله ناقل آخر', expired: 'انتهت المهلة' }[f.status]}</Chip>
            {f.quote && <span className="num muted"> {sar(f.quote.total_halalas)} ر.س</span>}{f.reason && <div className="tiny muted">{f.reason}</div>}<div className="tiny muted">{dt(f.sent_at)}{f.responded_at && ` ← ${dt(f.responded_at)} ${f.responded_by_name || ''}`}</div></div>)}</Card>}
          {(t.inventory?.length > 0 || t.fuelings?.length > 0) && <Card title="المخزون والتزويد المرتبط بالرحلة">
            {t.inventory.map((m) => <div key={m.id} className="small mb"><Chip tone="info">{{ receipt: 'استلام في خزان', direct_allocation: 'دفعة تزويد مباشر', return: 'مرتجع للصهريج', adjustment: 'تسوية' }[m.kind] || m.kind}</Chip> <span className="num">{liters(m.quantity_ml)}</span> لتر {m.tank_code ? <a href={'/tanks/' + m.tank_id} onClick={(e) => { e.preventDefault(); navigate('/tanks/' + m.tank_id); }} style={{ color: 'var(--brand)' }}>خزان {m.tank_code}</a> : ''} · <span className="muted">{dt(m.effective_at)}</span></div>)}
            {t.fuelings.length > 0 && <><div className="small muted mt">تعبئات المعدات من هذه الرحلة مباشرة ({t.fuelings.length}):</div>{t.fuelings.map((f) => <div key={f.id} className="small"><a href={'/fuelings/' + f.id} onClick={(e) => { e.preventDefault(); navigate('/fuelings/' + f.id); }} style={{ color: 'var(--brand)' }}>{f.number}</a> · {f.asset_code} · <span className="num">{liters(f.quantity_ml, 1)}</span> لتر</div>)}</>}
          </Card>}
          {t.invoice && <Card title="الفاتورة"><div className="small"><b>{t.invoice.number}</b> · <span className="num">{sar(t.invoice.total_halalas)}</span> ر.س · مسدد <span className="num">{sar(t.invoice.paid_halalas)}</span> <Chip tone={t.invoice.status === 'paid' ? 'good' : 'warn'}>{{ issued: 'مصدرة', partially_paid: 'مسددة جزئيًا', paid: 'مسددة' }[t.invoice.status]}</Chip></div></Card>}
          {t.exceptions.length > 0 && <Card title="الاستثناءات" icon={<AlertTriangle size={16} color="var(--warn)" />}>{t.exceptions.map((e) => <div key={e.id} className="small" style={{ marginBottom: 8 }}><Chip tone={e.status === 'open' ? 'bad' : e.status === 'approved' ? 'good' : ''}>{EXC_TYPE[e.type]}</Chip> {e.title}{e.decision_reason && <div className="muted">القرار: {e.decision_reason}</div>}</div>)}</Card>}
          <Card title="السجل الزمني">
            <ul className="tl">{t.events.map((e) => (
              <li key={e.id} className="done"><div className="small" style={{ fontWeight: 600 }}>{e.to_status ? ({ awaiting_acceptance: 'إنشاء الطلب', awaiting_assignment: 'قبول الناقل' }[e.to_status] || FLOW.find((f) => f[0] === e.to_status)?.[1] || { under_review: 'بانتظار المراجعة', cancelled: 'إلغاء', rejected: 'رفض', on_hold: 'توقف' }[e.to_status] || e.to_status) : { photo: 'صورة: ' + (PHOTO[e.note] || ''), stop_delivered: 'تسليم ' + (e.note || ''), receiver_confirmed: 'تأكيد المستلم', receiver_disputed: 'اعتراض المستلم' }[e.type] || e.type}</div>
                <div className="tiny muted">{dt(e.captured_at)} · {e.actor_name || (e.actor_role === 'site_receiver_link' ? 'رابط المستلم' : 'النظام')}{e.type !== 'photo' && e.note ? ' · ' + e.note : ''}</div></li>
            ))}</ul>
          </Card>
          <Card title="سجل الإسناد">{t.history.map((h) => <div key={h.id} className="small" style={{ marginBottom: 6 }}><Truck size={13} /> {{ offered: 'عُرض على', accepted: 'قبل', rejected: 'رفض', assigned: 'أُسند', reassigned: 'أعيد الإسناد', released: 'حُرر الحجز' }[h.action]} {h.carrier_name} {h.plate && `· ${h.plate} · ${h.driver_name}`}{h.reason && ` — ${h.reason}`}<div className="tiny muted">{dt(h.at)} {h.by_name && '· ' + h.by_name}</div></div>)}</Card>
        </div>
      </div>
      {modal?.type === 'assign' && <AssignModal trip={t} onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
      {modal?.type === 'counter' && <CounterModal trip={t} onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
      {modal?.type === 'confirm' && <ConfirmModal trip={t} stop={modal.stop} onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
    </>
  );
}
