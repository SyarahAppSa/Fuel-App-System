// «العمليات التشغيلية»: جاهزية الأسطول، إيقاف المركبات والمعدات والسائقين، طلبات إعادة التفعيل، المحاضر، التقرير والصلاحيات
import React, { useEffect, useState } from 'react';
import { Wrench, Warehouse, AlertTriangle, PauseCircle, CheckCircle2, Plane, CalendarClock, ClipboardCheck, FileSpreadsheet, Camera, Paperclip, X, Plus, ShieldCheck, History, Truck, User, Tractor, ExternalLink, Search, Copy, Smartphone } from 'lucide-react';
import { api, useApi, navigate, auth, dt, dOnly, fail, toast, n, query, usePath } from '../lib.js';
import { Card, Chip, Spinner, Empty, Alert, Field, Modal } from '../ui.jsx';
import { Title, useMe } from '../ctx.jsx';

const qs = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();
const TYPE_ICON = { asset: Tractor, vehicle: Truck, driver: User };
const KIND_ICON = { workshop: Wrench, warehouse: Warehouse, accident: AlertTriangle, other: PauseCircle, leave: Plane, hr_other: User };
const STATUS_TONE = (s) => (s === 'ready' ? 'good' : s === 'leave' ? 'warn' : s === 'accident' ? 'bad' : 'warn');
const REQ_TONE = { pending: 'warn', approved: 'good', rejected: 'bad', cancelled: '' };
const DOC_AR = { photo: 'صور', maintenance_report: 'تقرير الصيانة', handover: 'محضر الاستلام', readiness: 'مستندات الجاهزية', accident: 'مستندات الحادث', hr: 'مرفق موارد بشرية', other: 'مرفق' };
export const OPS_NAV = [['/ops', 'لوحة الجاهزية', 'view'], ['/ops/list', 'الأصول والحالة', 'view'], ['/ops/requests', 'الطلبات والموافقات', 'view'], ['/ops/handovers', 'محاضر التسليم والاستلام', 'view'], ['/ops/report', 'تقرير الإيقاف والتفعيل', 'view'], ['/ops/settings', 'الأسباب والصلاحيات', 'admin'], ['/ops/consents', 'إقرار الجوال', 'hr']];
const fileUrl = (id) => `/api/files/${id}?token=${auth.token}`;

/** رفع مرفقات (تصوير بالجوال مباشرة للصور) */
function Uploader({ kinds, value, onChange, capture }) {
  const [kind, setKind] = useState(kinds[0]); const [busy, setBusy] = useState(false);
  const add = async (e) => {
    const files = [...e.target.files]; e.target.value = ''; if (!files.length) return; setBusy(true);
    try { const out = []; for (const f of files) { const fd = new FormData(); fd.append('file', f); const r = await api('/ops/files', { method: 'POST', form: fd }); out.push({ file_id: r.file_id, kind, name: f.name }); } onChange([...value, ...out]); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <div className="ops-up">
      <div className="row">
        {kinds.length > 1 && <select className="input" style={{ maxWidth: 190 }} value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{DOC_AR[k]}</option>)}</select>}
        <label className="btn outline sm" style={{ cursor: 'pointer' }}>{kind === 'photo' ? <Camera size={15} /> : <Paperclip size={15} />} {busy ? 'جارٍ الرفع…' : kind === 'photo' ? 'التقاط / إرفاق صور' : `إرفاق ${DOC_AR[kind]}`}
          <input type="file" hidden multiple accept={kind === 'photo' ? 'image/*' : 'image/*,application/pdf'} capture={kind === 'photo' && capture ? 'environment' : undefined} onChange={add} data-upload={kind} /></label>
      </div>
      {value.length > 0 && <div className="ops-files">{value.map((f, i) => <span key={f.file_id} className="chip">{DOC_AR[f.kind]}: {f.name}<button type="button" className="x" onClick={() => onChange(value.filter((_, j) => j !== i))}><X size={12} /></button></span>)}</div>}
    </div>
  );
}
const Files = ({ files }) => (files?.length ? <div className="ops-files">{files.map((f) => <a key={f.file_id + f.kind} className="chip" href={fileUrl(f.file_id)} target="_blank" rel="noreferrer">{f.kind === 'photo' ? <Camera size={12} /> : <Paperclip size={12} />} {f.kind_ar || DOC_AR[f.kind]}</a>)}</div> : null);

/* ================= لوحة الجاهزية ================= */
export function OpsBoard() {
  const b = useApi('/ops/board');
  if (b.loading) return <Spinner />; if (b.error) return <Alert tone="bad">{b.error.message}</Alert>;
  const d = b.data; const ICON = { eq_ready: CheckCircle2, workshop: Wrench, warehouse: Warehouse, accident: AlertTriangle, other: PauseCircle, drv_ready: User, leave: Plane, leave_next: CalendarClock, pending: ClipboardCheck };
  return (
    <>
      <Title sub="الجاهز للتشغيل، والموقوف حسب السبب، والسائقون في إجازة، وطلبات التفعيل — كل رقم يفتح السجلات التي كوّنته">جاهزية الأسطول</Title>
      <div className="ops-tiles">
        {d.tiles.map((t) => { const I = ICON[t.key] || PauseCircle; return (
          <button key={t.key} className={'card ops-tile ' + (t.tone || '')} data-tile={t.key} onClick={() => navigate(t.link || '/ops/list?' + qs(t.filter))}>
            <span className="ico"><I size={20} /></span><span className="lbl">{t.label}</span>
            <b className="num">{t.value}{t.of != null && <small> / {t.of}</small>}</b>
          </button>); })}
      </div>
      <Card title="مواعيد العودة المتوقعة" icon={<CalendarClock size={17} color="var(--brand)" />}>
        {!d.upcoming.length ? <Empty>لا توجد إيقافات أو إجازات بمواعيد عودة</Empty> : <div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>الأصل / السائق</th><th>السبب</th><th>الحالة</th><th>من</th><th>العودة المتوقعة</th></tr></thead>
          <tbody>{d.upcoming.map((u) => <tr key={u.hold_id} className="click" onClick={() => navigate(`/ops/profile/${u.type}/${u.id}`)}><td className="num">{u.no}</td><td><b>{u.label}</b></td><td>{u.reason_name}</td><td><Chip tone={u.status === 'open' ? 'warn' : 'info'}>{u.status === 'open' ? 'جارٍ' : 'مجدول'}</Chip></td><td className="num small">{dOnly(u.starts_at)}</td><td className="num small">{dOnly(u.expected_end)}</td></tr>)}</tbody></table></div>}
      </Card>
    </>
  );
}

/* ================= قائمة الأصول والسائقين ================= */
export function OpsList() {
  const me = useMe(); const path = usePath();
  const [f, setF] = useState(query());
  useEffect(() => setF(query()), [path]);
  const r = useApi('/ops/targets?' + qs(f), [qs(f)]);
  const set = (k, v) => { const nf = { ...f, [k]: v }; setF(nf); navigate('/ops/list?' + qs(nf), true); };
  const carrier = me.company.type === 'carrier';
  return (
    <>
      <Title sub="حالة كل أصل وسائق: جاهز، موقوف بسبب، أو في إجازة — مع سبب عدم التوفر وموعد العودة">{carrier ? 'المركبات والسائقون' : 'المعدات والمركبات'} — الحالة التشغيلية</Title>
      <div className="card filters row">
        <div className="tk-search grow"><Search size={16} /><input className="input" placeholder="اللوحة أو الرقم أو الاسم" value={f.q || ''} onChange={(e) => set('q', e.target.value)} /></div>
        {carrier && <select className="input" value={f.type || ''} onChange={(e) => set('type', e.target.value)}><option value="">مركبات وسائقون</option><option value="vehicle">المركبات</option><option value="driver">السائقون</option></select>}
        <select className="input" value={f.status || ''} onChange={(e) => set('status', e.target.value)}><option value="">كل الحالات</option><option value="ready">جاهز / متاح</option><option value="held">موقوف / في إجازة</option><option value="scheduled">عليه إجازة مجدولة</option><option value="pending">عليه طلب تفعيل</option></select>
        <select className="input" value={f.kind || ''} onChange={(e) => set('kind', e.target.value)}><option value="">كل الأسباب</option><option value="workshop">ورشة</option><option value="warehouse">مستودع</option><option value="accident">حادث</option><option value="other">إيقاف تشغيلي آخر</option>{carrier && <><option value="leave">إجازة</option><option value="hr_other">حالة وظيفية</option></>}</select>
      </div>
      {r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : !r.data.length ? <Empty>لا توجد سجلات بهذا الفلتر</Empty> :
        <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>النوع</th><th>الأصل / السائق</th>{!carrier && <th>المشروع</th>}<th>الحالة</th><th>سبب عدم التوفر</th><th>العودة المتوقعة</th><th>طلبات معلقة</th></tr></thead>
          <tbody>{r.data.map((x) => { const I = TYPE_ICON[x.type]; return (
            <tr key={x.type + x.id} className="click" data-target-row={`${x.type}:${x.id}`} onClick={() => navigate(`/ops/profile/${x.type}/${x.id}`)}>
              <td><I size={15} style={{ verticalAlign: -3 }} /> {x.type_ar}</td><td><b>{x.label}</b><div className="tiny muted">{x.name}</div></td>{!carrier && <td className="small">{x.project_code || '—'}</td>}
              <td><Chip tone={STATUS_TONE(x.status)}>{x.status_ar}</Chip>{x.blocks_fueling && <div className="tiny" style={{ color: 'var(--bad)' }}>التزويد موقوف</div>}{x.next_leave && <div className="tiny muted">إجازة {dOnly(x.next_leave.from)}</div>}</td>
              <td className="small">{x.reasons.join(' · ') || x.other_blockers.join(' · ') || '—'}</td><td className="num small">{x.expected_back ? dOnly(x.expected_back) : '—'}</td><td className="num">{x.pending_requests || '—'}</td>
            </tr>); })}</tbody></table></div></div>}
    </>
  );
}

/* ================= بروفايل الأصل / السائق ================= */
export function OpsProfile({ type, id }) {
  const p = useApi(`/ops/profile/${type}/${id}`, [type, id]);
  const [modal, setModal] = useState(null);
  if (p.loading && !p.data) return <Spinner />; if (p.error) return <Alert tone="bad">{p.error.message}</Alert>;
  const d = p.data, t = d.target, I = TYPE_ICON[type];
  const done = (msg) => { if (msg) toast(msg); setModal(null); p.reload(); };
  const live = d.holds.filter((h) => ['open', 'scheduled'].includes(h.status)), past = d.holds.filter((h) => !['open', 'scheduled'].includes(h.status));
  return (
    <>
      <Title sub={type === 'driver' ? 'الحالة الوظيفية وتوفر السائق للإسناد' : 'العمليات التشغيلية: الإيقاف وإعادة التفعيل والمحاضر'}><I size={22} style={{ verticalAlign: -4 }} /> {t.type_ar} {t.label}</Title>
      <div className="card ops-head" data-state={d.state.status}>
        <div className="grow">
          <Chip tone={STATUS_TONE(d.state.status)}>{d.state.status_ar}</Chip>
          {d.state.reasons.map((r) => <div key={r} className="small mt">{r}</div>)}
          {d.state.other_blockers.length > 0 && <div className="small mt" style={{ color: 'var(--bad)' }}>شروط جاهزية أخرى: {d.state.other_blockers.join('، ')}</div>}
          {d.restrictions.length > 0 && <div className="ops-restr">{d.restrictions.map((r, i) => <span key={i} className="chip bad">{r.label} منذ {dt(r.since)} <span className="tiny">({r.hold})</span></span>)}</div>}
          <div className="tiny muted mt">{[t.name, t.project_code && 'المشروع ' + t.project_code, t.branch_name, t.license_expiry && 'الرخصة حتى ' + t.license_expiry, t.docs_valid_until && 'الوثائق حتى ' + t.docs_valid_until].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="row">
          {(d.can.suspend || d.can.hr) && d.reasons.length > 0 && <button className="btn primary" data-act="suspend" onClick={() => setModal({ t: 'suspend' })}><PauseCircle size={16} /> {type === 'driver' ? 'إيقاف / إجازة' : type === 'vehicle' ? 'إيقاف المركبة' : 'إيقاف المعدة'}</button>}
          {d.can.handover && <button className="btn outline" data-act="handover" onClick={() => setModal({ t: 'handover' })}><ClipboardCheck size={16} /> محضر تسليم / استلام</button>}
        </div>
      </div>
      {d.upcoming_trips.length > 0 && <Alert tone={live.some((h) => h.status === 'open') ? 'warn' : 'info'}>رحلات مسندة: {d.upcoming_trips.map((x) => <a key={x.id} href={`/trips/${x.id}`} onClick={(e) => { e.preventDefault(); navigate(`/trips/${x.id}`); }} style={{ marginInlineEnd: 10 }}>{x.number} ({dt(x.planned_start)})</a>)}</Alert>}
      <Card title={`أسباب الإيقاف المفتوحة (${live.length})`} icon={<PauseCircle size={17} color="var(--brand)" />}>
        {!live.length ? <Empty>لا يوجد سبب إيقاف مفتوح — {type === 'driver' ? 'السائق متاح للإسناد' : 'الأصل جاهز للتشغيل'}</Empty> : <div className="stack">{live.map((h) => <HoldCard key={h.id} h={h} d={d} onAct={setModal} />)}</div>}
      </Card>
      <div className="grid g2 mt">
        <Card title="طلبات إعادة التفعيل" icon={<ShieldCheck size={17} color="var(--brand)" />}>{!d.requests.length ? <Empty>لا توجد طلبات</Empty> : <div className="stack">{d.requests.map((r) => <ReqRow key={r.id} r={r} onDone={done} />)}</div>}</Card>
        {type !== 'driver' ? <Card title="محاضر التسليم والاستلام" icon={<ClipboardCheck size={17} color="var(--brand)" />}>{!d.handovers.length ? <Empty>لا توجد محاضر</Empty> : <div className="stack">{d.handovers.map((h) => <HandoverRow key={h.id} h={h} />)}</div>}</Card>
          : <Card title="السجل السابق" icon={<History size={17} color="var(--brand)" />}>{!past.length ? <Empty>لا توجد أسباب سابقة</Empty> : <PastHolds past={past} />}</Card>}
      </div>
      {type !== 'driver' && past.length > 0 && <Card title="أسباب إيقاف سابقة" icon={<History size={17} color="var(--brand)" />}><PastHolds past={past} /></Card>}
      <Card title="سجل التدقيق" icon={<History size={17} color="var(--brand)" />}>
        {!d.trail.length ? <Empty>لا توجد إجراءات</Empty> : <ul className="ops-trail">{d.trail.map((a, i) => <li key={i}><span className="num tiny muted">{dt(a.at)}</span> <b>{a.action_ar}</b> — {a.user_name || 'النظام'}{a.data?.hold && <span className="tiny muted"> · {a.data.hold}</span>}{a.data?.request && <span className="tiny muted"> · {a.data.request}</span>}{a.data?.handover && <span className="tiny muted"> · {a.data.handover}</span>}{a.data?.reason && <span className="tiny"> · {a.data.reason}</span>}{a.data?.remaining?.length > 0 && <span className="tiny" style={{ color: 'var(--warn)' }}> · المتبقي: {a.data.remaining.join('، ')}</span>}{a.data?.note && <span className="tiny"> · {a.data.note}</span>}</li>)}</ul>}
      </Card>
      {modal?.t === 'suspend' && <SuspendModal d={d} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'request' && <RequestModal h={modal.h} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'edit' && <EditHoldModal h={modal.h} d={d} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'handover' && <HandoverModal target={{ type, id, label: t.label }} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}
const PastHolds = ({ past }) => <div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>السبب</th><th>من</th><th>إلى</th><th>الحالة</th><th>بطلب</th></tr></thead><tbody>{past.map((h) => <tr key={h.id}><td className="num">{h.no}</td><td>{h.reason_name}</td><td className="num small">{dt(h.starts_at)}</td><td className="num small">{dt(h.closed_at)}</td><td><Chip>{h.status_ar}</Chip>{h.cancel_reason && <div className="tiny muted">{h.cancel_reason}</div>}</td><td className="num small">{h.close_request_no || '—'}{h.closed_by_name && <div className="tiny muted">{h.closed_by_name}</div>}</td></tr>)}</tbody></table></div>;

const DETAIL_AR = { workshop_name: 'الورشة', work_order: 'أمر الصيانة', meter_value: 'العداد', expected_exit: 'الخروج المتوقع', warehouse_location: 'المستودع', receiver_name: 'المستلم', handed_at: 'وقت التسليم', condition: 'الحالة', accident_date: 'تاريخ الحادث', accident_place: 'موقع الحادث', report_no: 'رقم البلاغ', processing: 'المعالجة', reason_text: 'السبب', responsible: 'المسؤول', review_date: 'المراجعة', leave_type: 'نوع الإجازة', note: 'ملاحظات', status_text: 'الحالة' };
function fmtDetail(k, v, d) {
  if (k === 'processing') return d.processing[v] || v; if (k === 'leave_type') return d.leave_types[v] || v;
  if (/_date|expected_exit|review_date/.test(k)) return dOnly(v); if (k === 'handed_at') return dt(v); if (k === 'meter_value') return n(v); return v;
}
function HoldCard({ h, d, onAct }) {
  const I = KIND_ICON[h.kind] || PauseCircle;
  const cancel = async () => { const reason = prompt(h.status === 'scheduled' ? 'سبب إلغاء الإجازة / الإيقاف المجدول' : 'سبب إلغاء سبب الإيقاف (سُجّل خطأً)'); if (!reason) return; try { await api(`/ops/holds/${h.id}/cancel`, { method: 'POST', body: { reason } }); onAct(null); toast('أُلغي'); location.reload(); } catch (e) { fail(e); } };
  return (
    <div className="ops-hold" data-hold={h.no} data-kind={h.kind}>
      <div className="row"><span className="ico"><I size={18} /></span><div className="grow"><b>{h.reason_name}</b> <span className="num tiny muted">{h.no}</span> <Chip tone={h.status === 'open' ? 'warn' : 'info'}>{h.status === 'open' ? 'مفتوح' : 'مجدول'}</Chip>{h.has_pending && <Chip tone="info">عليه طلب تفعيل</Chip>}
        <div className="tiny muted">{h.status === 'scheduled' ? 'يبدأ' : 'منذ'} {dt(h.starts_at)}{h.expected_end && ` · العودة المتوقعة ${dOnly(h.expected_end)}`} · {h.by_name}</div></div>
        <div className="row">
          {h.can_request && <button className="btn sm primary" data-req-hold={h.no} onClick={() => onAct({ t: 'request', h })}><ShieldCheck size={14} /> طلب إعادة التفعيل</button>}
          {h.can_edit && <button className="btn sm outline" onClick={() => onAct({ t: 'edit', h })}>تحديث</button>}
          {h.can_cancel && <button className="btn sm" onClick={cancel}>إلغاء</button>}
        </div></div>
      {h.details ? <dl className="tk-dl mt">{Object.entries(h.details).map(([k, v]) => <React.Fragment key={k}><dt>{DETAIL_AR[k] || k}</dt><dd>{fmtDetail(k, v, d)}</dd></React.Fragment>)}</dl> : h.private && <div className="tiny muted mt">تفاصيل الموارد البشرية ومرفقاتها للمخولين فقط</div>}
      {h.blocks_fueling && <div className="tiny mt" style={{ color: 'var(--bad)' }}>يوقف التزويد عبر QR وNFC</div>}
      {h.affected?.length > 0 && <div className="small mt"><b>الرحلات المتأثرة:</b> {h.affected.map((x) => <div key={x.number} className="tiny">{x.number} — {x.action}</div>)}</div>}
      {h.required_docs?.length > 0 && h.status === 'open' && <div className="tiny muted mt">مطلوب عند طلب العودة: {h.required_docs.map((k) => DOC_AR[k]).join('، ')}</div>}
      <Files files={h.files} />
    </div>
  );
}
function ReqRow({ r, onDone, full }) {
  const decide = async (decision) => {
    const note = decision === 'reject' ? prompt('سبب الرفض') : prompt('ملاحظة الاعتماد (اختياري)') ?? '';
    if (decision === 'reject' && !note) return; if (note === null) return;
    try { const res = await api(`/ops/requests/${r.id}/decide`, { method: 'POST', body: { decision, note } }); onDone(res.message); } catch (e) { fail(e); }
  };
  const cancel = async () => { if (!confirm('إلغاء الطلب؟')) return; try { await api(`/ops/requests/${r.id}/cancel`, { method: 'POST' }); onDone('أُلغي الطلب'); } catch (e) { fail(e); } };
  return (
    <div className="ops-req" data-request={r.no}>
      <div className="row"><b className="num">{r.no}</b>{full && <a href={`/ops/profile/${r.target_type}/${r.target_id}`} onClick={(e) => { e.preventDefault(); navigate(`/ops/profile/${r.target_type}/${r.target_id}`); }}>{r.type_ar} {r.label} <ExternalLink size={12} /></a>}<Chip tone={REQ_TONE[r.status]}>{r.status_ar}</Chip><div className="grow" />
        {r.can_decide && <><button className="btn sm outline-good" data-approve={r.no} onClick={() => decide('approve')}><CheckCircle2 size={14} /> اعتماد</button><button className="btn sm" onClick={() => decide('reject')}>رفض</button></>}
        {r.status === 'pending' && r.mine && !r.can_decide && <button className="btn sm" onClick={cancel}>إلغاء</button>}</div>
      <div className="tiny muted">السبب: {r.reason_name || r.kind_ar} {r.hold_no && `(${r.hold_no})`} · صاحب الطلب {r.requested_by_name} · {dt(r.created_at)} · جهة الاعتماد: <b>{r.approver_ar}</b></div>
      {r.note && <div className="small">{r.note}</div>}
      {r.decided_at && <div className="tiny">{r.status === 'approved' ? 'اعتمده' : r.status === 'rejected' ? 'رفضه' : 'أُلغي'} {r.decided_by_name} · {dt(r.decided_at)}{r.decision_note && ` — ${r.decision_note}`}</div>}
      <Files files={r.files} />{r.handovers?.length > 0 && <div className="tiny muted">محضر: {r.handovers.map((x) => x.no).join('، ')}</div>}
    </div>
  );
}
function HandoverRow({ h, showTarget }) {
  return (
    <div className="ops-req" data-handover={h.no}>
      <div className="row"><b className="num">{h.no}</b>{showTarget && <a href={`/ops/profile/${h.target_type}/${h.target_id}`} onClick={(e) => { e.preventDefault(); navigate(`/ops/profile/${h.target_type}/${h.target_id}`); }}>{h.label}</a>}<Chip tone={h.direction === 'in' ? 'warn' : 'good'}>{h.direction_ar}</Chip><span className="tiny muted">{h.place_ar}</span><div className="grow" /><span className="num tiny muted">{dt(h.at)}</span></div>
      <div className="small">المسلّم: <b>{h.from_party}</b> ← المستلم: <b>{h.to_party}</b>{h.meter_value != null && ` · العداد ${n(h.meter_value)}`}</div>
      {h.condition && <div className="tiny">الحالة: {h.condition}</div>}
      <div className="tiny muted">{h.hold_no ? `مرتبط بـ ${h.hold_no} (${h.reason_name})` : 'غير مرتبط بسبب إيقاف'}{h.request_no && ` · طلب ${h.request_no}`} · سجّله {h.by_name}</div>
      <Files files={h.files} />
    </div>
  );
}

function DetailFields({ kind, d, value, onChange, reasonKind }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  return (d.fields[kind] || []).map(([k, label, req, typ]) => (
    <Field key={k} label={label + (req ? ' *' : '')}>
      {k === 'processing' ? <select className="input" value={value[k] || ''} onChange={(e) => set(k, e.target.value)}><option value="">اختر</option>{Object.entries(d.processing).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
        : k === 'leave_type' ? <select className="input" value={value[k] || ''} onChange={(e) => set(k, e.target.value)}><option value="">اختر</option>{Object.entries(d.leave_types).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
          : <input className="input" name={k} type={typ === 'date' ? 'date' : typ === 'datetime' ? 'datetime-local' : typ === 'number' ? 'number' : 'text'} value={value[k] ?? ''} onChange={(e) => set(k, e.target.value)} />}
    </Field>));
}
function SuspendModal({ d, onClose, onDone }) {
  const [rid, setRid] = useState(d.reasons[0]?.id || ''); const r = d.reasons.find((x) => x.id === rid);
  const [det, setDet] = useState({}); const [files, setFiles] = useState([]); const [dates, setDates] = useState({ starts_at: '', ends_at: '' }); const [busy, setBusy] = useState(false); const [res, setRes] = useState(null);
  const hrKind = ['leave', 'hr_other'].includes(r?.kind);
  const save = async () => {
    setBusy(true);
    try {
      const details = { ...det }; if (details.handed_at) details.handed_at = new Date(details.handed_at).toISOString();
      const out = await api('/ops/holds', { method: 'POST', body: { target_type: d.target.type, target_id: d.target.id, reason_id: rid, details, files, ...(hrKind ? dates : {}) } });
      if (out.affected_trips.length) setRes(out); else onDone(out.status === 'scheduled' ? `جُدول ${out.no}` : `أُوقف ${out.no}`);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  if (res) return <Modal title={`سُجّل ${res.no}`} onClose={() => onDone()}><Alert tone="warn">نُبّه فريق التشغيل بالرحلات المتأثرة:</Alert><ul>{res.affected_trips.map((x) => <li key={x.number}><b>{x.number}</b> — {x.action}</li>)}</ul><button className="btn primary" onClick={() => onDone()}>تم</button></Modal>;
  return (
    <Modal title={`${d.target.type === 'driver' ? 'إيقاف / إجازة' : 'إيقاف'} — ${d.target.label}`} onClose={onClose} footer={<button className="btn primary" disabled={busy || !rid} onClick={save} data-save-hold>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>}>
      <div className="stack">
        <Field label="سبب الإيقاف"><select className="input" data-reason value={rid} onChange={(e) => { setRid(e.target.value); setDet({}); }}>{d.reasons.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        {r && <div className="tiny muted">جهة اعتماد العودة: <b>{r.approver_ar}</b>{r.required_docs.length > 0 && ` · مطلوب عند العودة: ${r.required_ar}`}{r.blocks_fueling ? ' · يوقف التزويد عبر QR وNFC' : ''}</div>}
        {hrKind && <div className="grid g2"><Field label={'من تاريخ' + (r.kind === 'leave' ? ' *' : '')}><input className="input" type="date" name="starts_at" value={dates.starts_at} onChange={(e) => setDates({ ...dates, starts_at: e.target.value })} /></Field><Field label={'إلى تاريخ' + (r.kind === 'leave' ? ' *' : '')}><input className="input" type="date" name="ends_at" value={dates.ends_at} onChange={(e) => setDates({ ...dates, ends_at: e.target.value })} /></Field></div>}
        {r && <div className="grid g2"><DetailFields kind={r.kind} d={d} value={det} onChange={setDet} /></div>}
        {r && <Uploader capture kinds={hrKind ? ['hr'] : r.kind === 'accident' ? ['photo', 'accident'] : ['photo']} value={files} onChange={setFiles} />}
        {r && ['workshop', 'warehouse'].includes(r.kind) && <div className="tiny muted">يُنشأ محضر تسليم تلقائيًا بالصور والعداد ويرتبط بهذا الإيقاف.</div>}
        {r && d.target.type !== 'asset' && <div className="tiny muted">{hrKind ? 'إذا تعارضت الإجازة مع رحلات مسندة يُنبَّه التشغيل فورًا.' : 'يُمنع إسناد رحلات جديدة، ويُنبَّه التشغيل بأي رحلة جارية أو مسندة.'}</div>}
      </div>
    </Modal>
  );
}
function EditHoldModal({ h, d, onClose, onDone }) {
  const [det, setDet] = useState(h.details || {}); const [files, setFiles] = useState([]); const [dates, setDates] = useState({ starts_at: h.starts_at?.slice(0, 10), ends_at: h.expected_end?.slice(0, 10) });
  const save = async () => { try { const details = { ...det }; if (details.handed_at && !details.handed_at.endsWith('Z')) details.handed_at = new Date(details.handed_at).toISOString(); await api(`/ops/holds/${h.id}`, { method: 'PUT', body: { details, files, ...(h.private ? dates : {}) } }); onDone('حُدّثت البيانات'); } catch (e) { fail(e); } };
  const fix = Object.fromEntries(Object.entries(det).map(([k, v]) => [k, /_date|expected_exit|review_date/.test(k) && v ? String(v).slice(0, 10) : v]));
  return (
    <Modal title={`تحديث ${h.no} — ${h.reason_name}`} onClose={onClose} footer={<button className="btn primary" onClick={save}>حفظ</button>}>
      <div className="stack">
        {h.private && <div className="grid g2"><Field label="من"><input className="input" type="date" disabled={h.status !== 'scheduled'} value={dates.starts_at || ''} onChange={(e) => setDates({ ...dates, starts_at: e.target.value })} /></Field><Field label="إلى"><input className="input" type="date" value={dates.ends_at || ''} onChange={(e) => setDates({ ...dates, ends_at: e.target.value })} /></Field></div>}
        <div className="grid g2"><DetailFields kind={h.kind} d={d} value={fix} onChange={setDet} /></div>
        <Uploader kinds={h.private ? ['hr'] : ['photo', 'accident', 'other']} value={files} onChange={setFiles} capture />
      </div>
    </Modal>
  );
}
function RequestModal({ h, onClose, onDone }) {
  const [note, setNote] = useState(''); const [files, setFiles] = useState([]); const [busy, setBusy] = useState(false);
  const kinds = [...new Set([...(h.required_docs || []).filter((k) => k !== 'handover'), h.private ? 'hr' : 'photo', 'other'])];
  const save = async () => { setBusy(true); try { const r = await api('/ops/requests', { method: 'POST', body: { hold_id: h.id, note, files } }); onDone(`رُفع الطلب ${r.no} — بانتظار اعتماد ${r.approver_ar}`); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <Modal title={`طلب إعادة تفعيل — ${h.reason_name} (${h.no})`} onClose={onClose} footer={<button className="btn primary" disabled={busy} onClick={save} data-send-request>{busy ? 'جارٍ الإرسال…' : 'رفع الطلب'}</button>}>
      <div className="stack">
        {h.required_docs?.length > 0 && <Alert tone="info">المطلوب لهذا السبب: {h.required_docs.map((k) => DOC_AR[k]).join('، ')}{h.required_docs.includes('handover') && ' (سجّل محضر الاستلام من زر «محضر تسليم / استلام» ويرتبط تلقائيًا)'}</Alert>}
        <Field label="ملاحظات"><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: انتهت الصيانة وتم الفحص" /></Field>
        <Uploader kinds={kinds} value={files} onChange={setFiles} capture />
        <div className="tiny muted">اعتماد الطلب يغلق هذا السبب وحده؛ إذا بقي سبب آخر مفتوح يستمر الإيقاف.</div>
      </div>
    </Modal>
  );
}
function HandoverModal({ target, onClose, onDone, targets }) {
  const me = useMe();
  const [b, setB] = useState({ target: target ? `${target.type}:${target.id}` : '', direction: 'in', from_party: me.user.name, to_party: '', condition: '', meter_value: '', at: '' }); const [files, setFiles] = useState([]); const [busy, setBusy] = useState(false);
  const set = (k, v) => setB({ ...b, [k]: v });
  const save = async () => {
    setBusy(true);
    try {
      const [target_type, target_id] = b.target.split(':');
      const pos = await new Promise((res) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => res(p.coords), () => res(null), { timeout: 4000 }) : res(null)));
      const r = await api('/ops/handovers', { method: 'POST', body: { target_type, target_id, direction: b.direction, from_party: b.from_party, to_party: b.to_party, condition: b.condition, meter_value: b.meter_value, at: b.at ? new Date(b.at).toISOString() : undefined, lat: pos?.latitude, lng: pos?.longitude, files } });
      onDone(`سُجّل ${r.no}${r.linked_hold ? ` ورُبط بـ ${r.linked_hold.no} (${r.linked_hold.reason})` : ''}${r.linked_request ? ` وبطلب ${r.linked_request.no}` : ''}`);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <Modal title="محضر تسليم / استلام" onClose={onClose} footer={<button className="btn primary" disabled={busy} onClick={save} data-save-handover>{busy ? 'جارٍ الحفظ…' : 'حفظ المحضر'}</button>}>
      <div className="stack">
        {targets ? <Field label="المركبة / المعدة"><select className="input" value={b.target} onChange={(e) => set('target', e.target.value)}><option value="">اختر</option>{targets.map((t) => <option key={t.type + t.id} value={`${t.type}:${t.id}`}>{t.label} — {t.status_ar}</option>)}</select></Field> : <div><b>{target.label}</b></div>}
        <div className="seg"><button type="button" className={b.direction === 'in' ? 'on' : ''} onClick={() => set('direction', 'in')}>تسليم (دخول ورشة / مستودع)</button><button type="button" className={b.direction === 'out' ? 'on' : ''} onClick={() => set('direction', 'out')}>استلام (خروج)</button></div>
        <div className="grid g2"><Field label="الطرف المسلّم *"><input className="input" name="from_party" value={b.from_party} onChange={(e) => set('from_party', e.target.value)} /></Field><Field label="الطرف المستلم *"><input className="input" name="to_party" value={b.to_party} onChange={(e) => set('to_party', e.target.value)} /></Field>
          <Field label="قراءة العداد"><input className="input" type="number" name="meter_value" value={b.meter_value} onChange={(e) => set('meter_value', e.target.value)} /></Field><Field label="الوقت" hint="فارغ = الآن"><input className="input" type="datetime-local" value={b.at} onChange={(e) => set('at', e.target.value)} /></Field></div>
        <Field label="حالة المركبة / المعدة *"><textarea className="input" name="condition" rows={2} value={b.condition} onChange={(e) => set('condition', e.target.value)} /></Field>
        <Uploader kinds={['photo']} value={files} onChange={setFiles} capture />
        <div className="tiny muted">يُربط المحضر تلقائيًا بسبب الورشة أو المستودع المفتوح، وبطلب التفعيل المعلق عند الاستلام.</div>
      </div>
    </Modal>
  );
}

/* ================= الطلبات والموافقات ================= */
export function OpsRequests() {
  const [st, setSt] = useState('pending');
  const r = useApi('/ops/requests?' + qs({ status: st }), [st]);
  return (
    <>
      <Title sub="طلبات إعادة تفعيل المركبات والمعدات والسائقين: رقم، صاحب الطلب، السبب، المرفقات، جهة الاعتماد، والحالة">الطلبات والموافقات</Title>
      <div className="tabs">{[['pending', 'بانتظار الاعتماد'], ['approved', 'معتمدة'], ['rejected', 'مرفوضة'], ['', 'الكل']].map(([k, l]) => <button key={k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div>
      {r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : !r.data.length ? <Empty>لا توجد طلبات</Empty> :
        <div className="stack">{r.data.map((x) => <div key={x.id} className="card"><ReqRow r={x} full onDone={(m) => { if (m) toast(m); r.reload(); }} /></div>)}</div>}
    </>
  );
}

/* ================= المحاضر ================= */
export function OpsHandovers() {
  const r = useApi('/ops/handovers'); const t = useApi('/ops/targets'); const [open, setOpen] = useState(false); const me = useMe();
  const canAdd = (me.ops || []).some((p) => ['suspend', 'request'].includes(p));
  return (
    <>
      <Title sub="محاضر بالجوال: الطرف المسلّم والمستلم، الصور، الحالة، العداد والوقت — تُربط بالورشة أو المستودع أو طلب التفعيل">محاضر التسليم والاستلام</Title>
      {canAdd && <div className="row mb"><button className="btn primary" data-new-handover onClick={() => setOpen(true)}><Plus size={16} /> محضر جديد</button></div>}
      {r.loading ? <Spinner /> : !r.data?.length ? <Empty>لا توجد محاضر</Empty> : <div className="stack">{r.data.map((h) => <div key={h.id} className="card"><HandoverRow h={h} showTarget /></div>)}</div>}
      {open && <HandoverModal targets={(t.data || []).filter((x) => x.type !== 'driver')} onClose={() => setOpen(false)} onDone={(m) => { toast(m); setOpen(false); r.reload(); }} />}
    </>
  );
}

/* ================= التقرير ================= */
export function OpsReport() {
  const me = useMe(); const [f, setF] = useState({ from: '', to: '', type: '', kind: '', status: '' });
  const r = useApi('/ops/report?' + qs(f), [qs(f)]);
  const set = (k, v) => setF({ ...f, [k]: v }); const carrier = me.company.type === 'carrier';
  return (
    <>
      <Title sub="الأصل أو السائق، سبب الإيقاف، مدته، صاحب الإجراء، المعتمد ورقم الطلب">تقرير الإيقاف وإعادة التفعيل</Title>
      <div className="card filters row">
        <Field label="من"><input className="input" type="date" value={f.from} onChange={(e) => set('from', e.target.value)} /></Field><Field label="إلى"><input className="input" type="date" value={f.to} onChange={(e) => set('to', e.target.value)} /></Field>
        {carrier && <Field label="النوع"><select className="input" value={f.type} onChange={(e) => set('type', e.target.value)}><option value="">الكل</option><option value="vehicle">مركبات</option><option value="driver">سائقون</option></select></Field>}
        <Field label="السبب"><select className="input" value={f.kind} onChange={(e) => set('kind', e.target.value)}><option value="">الكل</option><option value="workshop">ورشة</option><option value="warehouse">مستودع</option><option value="accident">حادث</option><option value="other">تشغيلي آخر</option>{carrier && <><option value="leave">إجازة</option><option value="hr_other">حالة وظيفية</option></>}</select></Field>
        <Field label="الحالة"><select className="input" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">الكل</option><option value="open">مفتوح</option><option value="scheduled">مجدول</option><option value="closed">مغلق</option><option value="cancelled">ملغى</option></select></Field>
        <div className="grow" /><a className="btn outline-good" data-excel-ops href={`/api/ops/report?${qs({ ...f, format: 'xlsx' })}&token=${auth.token}`}><FileSpreadsheet size={16} /> تصدير Excel</a>
      </div>
      {r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : !r.data.rows.length ? <Empty>لا توجد سجلات</Empty> :
        <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>الأصل / السائق</th><th>السبب</th><th>الحالة</th><th>البداية</th><th>إعادة التفعيل</th><th>المدة</th><th>صاحب الإجراء</th><th>الطلب</th><th>المعتمد</th></tr></thead>
          <tbody>{r.data.rows.map((x) => <tr key={x.no} className="click" onClick={() => navigate(`/ops/profile/${x.target_type}/${x.target_id}`)}><td className="num">{x.no}</td><td>{x.type_ar} <b>{x.label}</b></td><td>{x.reason}</td><td><Chip>{x.status_ar}</Chip></td><td className="num small">{dt(x.starts_at)}</td><td className="num small">{dt(x.ended_at)}</td><td className="num small">{x.duration_d !== '' ? `${n(x.duration_d, 1)} يوم` : '—'}</td><td className="small">{x.by_name}</td><td className="num small">{x.request_no || '—'}</td><td className="small">{x.approved_by_name || '—'}</td></tr>)}</tbody></table></div></div>}
    </>
  );
}

/* ================= الأسباب والصلاحيات ================= */
export function OpsSettings() {
  const me = useMe(); const rs = useApi('/ops/reasons'); const g = useApi('/ops/grants'); const st = useApi('/ops/settings');
  const [edit, setEdit] = useState(null); const [ge, setGe] = useState(null);
  const carrier = me.company.type === 'carrier';
  const saveSettings = async (body) => { try { await api('/ops/settings', { method: 'PUT', body }); toast('حُفظت الإعدادات'); st.reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub="«العمليات التشغيلية»: من يعرض الحالة، ومن يوقف، ومن يرفع طلب التفعيل، ومن يعتمده — وعلى أي فروع وأصول">الأسباب والصلاحيات</Title>
      <Card title="صلاحيات المستخدمين — العمليات التشغيلية" icon={<ShieldCheck size={17} color="var(--brand)" />}>
        {g.loading ? <Spinner /> : g.error ? <Alert tone="bad">{g.error.message}</Alert> : <div className="tscroll"><table className="t ops-perm"><thead><tr><th>المستخدم</th>{g.data.perms.map((p) => <th key={p.key} className="small">{p.label}</th>)}<th>النطاق</th><th /></tr></thead>
          <tbody>{g.data.members.map((m) => <tr key={m.id} data-member={m.email}><td><b>{m.name}</b><div className="tiny muted">{m.email}</div></td>{g.data.perms.map((p) => <td key={p.key} className="c">{m.perms.includes(p.key) ? <CheckCircle2 size={16} color="var(--good)" /> : <span className="muted">—</span>}</td>)}
            <td className="small">{m.admin ? 'كل الشركة' : !m.branch_ids.length && !m.targets.length ? 'كل نطاقه' : [...m.branch_ids.map((b) => g.data.branches.find((x) => x.id === b)?.name), ...m.targets.map((t) => g.data.targets.find((x) => x.key === t)?.label)].filter(Boolean).join('، ')}{!m.custom && !m.admin && <div className="tiny muted">افتراضي الدور</div>}</td>
            <td>{!m.admin && <button className="btn sm outline" onClick={() => setGe({ ...m })}>تعديل</button>}</td></tr>)}</tbody></table></div>}
      </Card>
      <Card title="أسباب الإيقاف ومسار الاعتماد" icon={<PauseCircle size={17} color="var(--brand)" />} actions={<button className="btn sm primary" onClick={() => setEdit({ target: 'equipment', kind: 'other', name: '', approver: 'ops', required_docs: [], blocks_fueling: false, active: true })}><Plus size={14} /> سبب جديد</button>}>
        {rs.loading ? <Spinner /> : <div className="tscroll"><table className="t"><thead><tr><th>السبب</th>{carrier && <th>ينطبق على</th>}<th>التصنيف</th><th>جهة اعتماد العودة</th><th>المستندات المطلوبة</th>{!carrier && <th>يوقف التزويد QR/NFC</th>}<th>الحالة</th><th /></tr></thead>
          <tbody>{rs.data.map((r) => <tr key={r.id}><td><b>{r.name}</b></td>{carrier && <td>{r.target === 'driver' ? 'السائقون' : 'المركبات'}</td>}<td>{r.kind_ar}</td><td>{r.approver_ar}</td><td className="small">{r.required_ar}</td>{!carrier && <td>{r.blocks_fueling ? <Chip tone="bad">نعم</Chip> : 'لا'}</td>}<td>{r.active ? <Chip tone="good">مفعّل</Chip> : <Chip>موقوف</Chip>}</td><td><button className="btn sm outline" onClick={() => setEdit({ ...r, blocks_fueling: !!r.blocks_fueling, active: !!r.active })}>تعديل</button></td></tr>)}</tbody></table></div>}
      </Card>
      {st.data && <Card title="التنبيهات وإقرار الجوال" icon={<Smartphone size={17} color="var(--brand)" />}>
        <div className="row"><Field label="التنبيه قبل موعد العودة (ساعة)"><input className="input num" type="number" defaultValue={st.data.reminder_hours} onBlur={(e) => Number(e.target.value) !== st.data.reminder_hours && saveSettings({ reminder_hours: e.target.value })} /></Field>
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" data-consent-toggle checked={st.data.phone_consent} onChange={(e) => saveSettings({ phone_consent: e.target.checked })} /> تفعيل «إقرار الجوال الإلكتروني» لرمز شريحة الوقود (إضافة اختيارية)</label></div>
        {st.data.phone_consent && <Field label={`نص الإقرار (النسخة ${st.data.consent_version}) — يُستبدل بنص نموذج الشركة المعتمد`}><textarea className="input" rows={5} defaultValue={st.data.consent_text} onBlur={(e) => e.target.value.trim() !== st.data.consent_text && saveSettings({ consent_text: e.target.value })} /></Field>}
      </Card>}
      {edit && <ReasonModal r={edit} carrier={carrier} onClose={() => setEdit(null)} onDone={() => { setEdit(null); rs.reload(); }} />}
      {ge && <GrantModal m={ge} meta={g.data} onClose={() => setGe(null)} onDone={() => { setGe(null); g.reload(); }} />}
    </>
  );
}
function ReasonModal({ r, carrier, onClose, onDone }) {
  const [b, setB] = useState(r); const set = (k, v) => setB({ ...b, [k]: v });
  const kinds = b.target === 'driver' ? [['leave', 'إجازة'], ['hr_other', 'حالة وظيفية (موارد بشرية)'], ['other', 'إيقاف تشغيلي']] : [['workshop', 'ورشة'], ['warehouse', 'مستودع'], ['accident', 'حادث'], ['other', 'إيقاف تشغيلي آخر']];
  const save = async () => { try { await api(r.id ? `/ops/reasons/${r.id}` : '/ops/reasons', { method: r.id ? 'PUT' : 'POST', body: b }); toast('حُفظ السبب'); onDone(); } catch (e) { fail(e); } };
  return (
    <Modal title={r.id ? 'تعديل سبب إيقاف' : 'سبب إيقاف جديد'} onClose={onClose} footer={<button className="btn primary" onClick={save}>حفظ</button>}>
      <div className="stack">
        <Field label="اسم السبب"><input className="input" value={b.name} onChange={(e) => set('name', e.target.value)} /></Field>
        {carrier && <Field label="ينطبق على"><select className="input" value={b.target} onChange={(e) => setB({ ...b, target: e.target.value, kind: e.target.value === 'driver' ? 'leave' : 'other' })}><option value="equipment">المركبات</option><option value="driver">السائقون</option></select></Field>}
        <Field label="التصنيف (يحدد الحقول المطلوبة)"><select className="input" value={b.kind} onChange={(e) => set('kind', e.target.value)}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="جهة اعتماد العودة للتشغيل"><select className="input" value={b.approver} onChange={(e) => set('approver', e.target.value)}><option value="ops">التشغيل (صلاحية «اعتماد التفعيل»)</option><option value="hr">الموارد البشرية</option><option value="admin">مدير الشركة</option></select></Field>
        <Field label="المستندات المطلوبة عند طلب العودة"><div className="row">{Object.entries(DOC_AR).filter(([k]) => k !== 'other').map(([k, l]) => <label key={k} className="row small" style={{ gap: 4 }}><input type="checkbox" checked={b.required_docs.includes(k)} onChange={(e) => set('required_docs', e.target.checked ? [...b.required_docs, k] : b.required_docs.filter((x) => x !== k))} /> {l}</label>)}</div></Field>
        {!carrier && <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={b.blocks_fueling} onChange={(e) => set('blocks_fueling', e.target.checked)} /> هذا السبب يوقف التزويد عبر QR وNFC أيضًا</label>}
        <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={b.active} onChange={(e) => set('active', e.target.checked)} /> متاح للاستخدام</label>
      </div>
    </Modal>
  );
}
function GrantModal({ m, meta, onClose, onDone }) {
  const [b, setB] = useState({ perms: m.perms, branch_ids: m.branch_ids, targets: m.targets });
  const tog = (k, v) => setB({ ...b, [k]: b[k].includes(v) ? b[k].filter((x) => x !== v) : [...b[k], v] });
  const save = async () => { try { await api(`/ops/grants/${m.id}`, { method: 'PUT', body: b }); toast('حُفظت الصلاحيات'); onDone(); } catch (e) { fail(e); } };
  return (
    <Modal title={`العمليات التشغيلية — ${m.name}`} onClose={onClose} footer={<button className="btn primary" onClick={save} data-save-grant>حفظ</button>} wide>
      <div className="stack">
        <Field label="الإجراءات المسموحة">{meta.perms.map((p) => <label key={p.key} className="row small" style={{ gap: 6 }}><input type="checkbox" data-perm={p.key} checked={b.perms.includes(p.key)} onChange={() => tog('perms', p.key)} /> {p.label}</label>)}</Field>
        {meta.branches.length > 0 && <Field label="الفروع (فارغ = كل نطاق المستخدم)"><div className="row">{meta.branches.map((x) => <label key={x.id} className="row small" style={{ gap: 4 }}><input type="checkbox" checked={b.branch_ids.includes(x.id)} onChange={() => tog('branch_ids', x.id)} /> {x.name}</label>)}</div></Field>}
        <Field label="أصول / سائقون محددون (اختياري)"><div className="ops-pick">{meta.targets.map((x) => <label key={x.key} className="row small" style={{ gap: 4 }}><input type="checkbox" checked={b.targets.includes(x.key)} onChange={() => tog('targets', x.key)} /> {x.label}</label>)}</div></Field>
      </div>
    </Modal>
  );
}

/* ================= إقرار الجوال ================= */
export function OpsConsents() {
  const r = useApi('/ops/consents'); const [b, setB] = useState({ employee: '', phone: '' }); const [link, setLink] = useState(null);
  if (r.loading) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const d = r.data;
  const create = async () => { try { const x = await api('/ops/consents', { method: 'POST', body: b }); setLink(location.origin + x.link); r.reload(); } catch (e) { fail(e); } };
  const revoke = async (id) => { const reason = prompt('سبب الإلغاء'); if (reason === null) return; try { await api(`/ops/consents/${id}/revoke`, { method: 'POST', body: { reason } }); r.reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub="موافقة الموظف على رقم الجوال المعتمد لاستلام رمز شريحة الوقود — لا يُخزّن الرمز السري ولا يظهر في أي تقرير">إقرار الجوال الإلكتروني</Title>
      {!d.enabled ? <Alert tone="info">الإضافة غير مفعّلة — فعّلها من «الأسباب والصلاحيات».</Alert> : <Card title="إصدار إقرار" icon={<Smartphone size={17} color="var(--brand)" />}>
        <div className="row"><select className="input" value={b.employee} onChange={(e) => { const emp = d.employees.find((x) => x.key === e.target.value); setB({ employee: e.target.value, phone: emp?.phone || '' }); }}><option value="">اختر الموظف</option>{d.employees.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select>
          <input className="input num" placeholder="05xxxxxxxx" value={b.phone} onChange={(e) => setB({ ...b, phone: e.target.value })} /><button className="btn primary" onClick={create}>إصدار رابط الإقرار</button></div>
        {link && <Alert tone="good">أرسل الرابط للموظف ليوافق من جواله: <span className="num small">{link}</span> <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link); toast('نُسخ'); }}><Copy size={13} /></button></Alert>}
      </Card>}
      <div className="row mb mt"><div className="grow" /><a className="btn outline-good" href={`/api/ops/consents/export?token=${auth.token}`}><FileSpreadsheet size={16} /> Excel</a></div>
      {!d.rows.length ? <Empty>لا توجد إقرارات</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>الموظف</th><th>الجوال المعتمد</th><th>الحالة</th><th>وقت الموافقة</th><th>الجهاز / IP</th><th /></tr></thead>
        <tbody>{d.rows.map((c) => <tr key={c.id}><td className="num">{c.no}</td><td>{c.employee_name}</td><td className="num">{c.phone}</td><td><Chip tone={c.status === 'accepted' ? 'good' : c.status === 'pending' ? 'warn' : ''}>{c.status_ar}</Chip>{c.link && <div className="tiny"><a href={c.link} target="_blank" rel="noreferrer">رابط الإقرار</a></div>}</td><td className="num small">{dt(c.accepted_at)}</td><td className="tiny">{c.device || '—'}<div className="num">{c.ip || ''}</div></td><td>{['pending', 'accepted'].includes(c.status) && <button className="btn sm" onClick={() => revoke(c.id)}>إلغاء</button>}</td></tr>)}</tbody></table></div></div>}
    </>
  );
}
export function PublicConsent({ token }) {
  const r = useApi(`/public/consent/${token}`); const [last4, setLast4] = useState(''); const [agree, setAgree] = useState(false); const [done, setDone] = useState(false);
  const send = async () => { try { await api(`/public/consent/${token}/accept`, { method: 'POST', body: { phone_last4: last4, agree } }); setDone(true); } catch (e) { fail(e); } };
  return (
    <div className="public-wrap"><div className="card" style={{ maxWidth: 560, margin: '24px auto' }}>
      {r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : <div className="stack">
        <h2 style={{ margin: 0 }}>إقرار رقم الجوال — {r.data.company_name}</h2>
        <div className="small">الموظف: <b>{r.data.employee_name}</b> · رقم الجوال المعتمد: <b className="num" dir="ltr">{r.data.phone_masked}</b> · رقم الإقرار {r.data.no}</div>
        <p style={{ lineHeight: 1.9 }}>{r.data.text}</p>
        {done || r.data.status === 'accepted' ? <Alert tone="good">تم تسجيل موافقتك. شكرًا لك.</Alert> : !r.data.valid ? <Alert tone="warn">هذا الإقرار غير متاح للتوقيع ({r.data.status}).</Alert> : <>
          <Field label="للتأكيد: اكتب آخر 4 أرقام من جوالك"><input className="input num" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))} /></Field>
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> قرأت الإقرار وأوافق عليه</label>
          <button className="btn primary" disabled={!agree || last4.length !== 4} onClick={send}>موافقة</button>
          <div className="tiny muted">يُسجَّل وقت الموافقة والجهاز. لن يُطلب منك الرمز السري هنا أبدًا.</div></>}
      </div>}
    </div></div>
  );
}
