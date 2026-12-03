// «العُهد والطلبات والموافقات»: العُهد والأصول، المستودعات وقطع الغيار، طلباتي، الموافقات، العقود، التقارير
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Package, Warehouse, FilePlus2, Inbox, FileSignature, BarChart3, QrCode, Camera, Paperclip, X, Plus, CheckCircle2, XCircle, Undo2, MessageSquare, Printer, FileSpreadsheet, Upload, ArrowLeftRight, Wrench, ShieldCheck, Send, History, User, Search, ClipboardList, Settings2, Laptop, Clock, ExternalLink, Copy } from 'lucide-react';
import { api, useApi, navigate, auth, dt, dOnly, fail, toast, n, query, usePath, opId } from '../lib.js';
import { Card, Chip, Spinner, Empty, Alert, Field, Modal } from '../ui.jsx';
import { Title, useMe } from '../ctx.jsx';

const qs = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null && v !== false)).toString();
const sar = (v) => (v == null ? '—' : `${n(v, 2)} ر.س`);
const ic = (I) => <I size={17} color="var(--brand)" />;
const go = (to) => (e) => { e?.preventDefault?.(); navigate(to); };
const L = ({ to, children }) => <a href={to} onClick={go(to)}>{children}</a>;
const RQ_TONE = { pending: 'warn', returned: 'info', rejected: 'bad', approved: 'brand', partially_fulfilled: 'info', fulfilled: 'good', completed: 'good', cancelled: '' };
const AS_TONE = { available: 'good', assigned: 'brand', maintenance: 'warn', lost: 'bad', damaged: 'bad', review: 'warn', retired: '' };
const CT_TONE = { approved: 'info', sent: 'warn', signed: 'brand', active: 'good', expired: 'bad', renewed: '', terminated: '' };
const fileUrl = (id) => `/api/files/${id}?token=${auth.token}`;
export const cxHas = (me, ...p) => p.some((x) => (me?.cx || []).includes(x));
export const CX_NAV = [
  { to: '/cx/my', label: 'عُهدي', icon: Laptop },
  { to: '/cx/assets', label: 'الأصول', icon: Package, cx: ['assets', 'store', 'reports'] },
  { to: '/cx/stock', label: 'المستودعات وقطع الغيار', icon: Warehouse, cx: ['store', 'assets', 'reports'] },
  { to: '/cx/requests', label: 'طلباتي', icon: FilePlus2 },
  { to: '/cx/approvals', label: 'الموافقات', icon: Inbox },
  { to: '/cx/contracts', label: 'العقود', icon: FileSignature },
  { to: '/cx/reports', label: 'التقارير', icon: BarChart3, cx: ['reports'] },
  { to: '/cx/settings', label: 'إعداد المسارات والصلاحيات', icon: Settings2, cx: ['admin'] },
];

/* ---------------- أدوات ---------------- */
function Uploader({ kinds = ['photo'], value, onChange, labels = {} }) {
  const [kind, setKind] = useState(kinds[0]); const [busy, setBusy] = useState(false);
  const LBL = { photo: 'صور', attachment: 'مرفق', quote: 'عرض سعر', contract_version: 'العرض / مسودة العقد', maintenance_report: 'تقرير', ...labels };
  const add = async (e) => {
    const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return; setBusy(true);
    try { const out = []; for (const f of fs) { const fd = new FormData(); fd.append('file', f); const r = await api('/cx/files', { method: 'POST', form: fd }); out.push({ file_id: r.file_id, kind, name: f.name }); } onChange([...value, ...out]); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <div className="ops-up"><div className="row">
      {kinds.length > 1 && <select className="input" style={{ maxWidth: 200 }} value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{LBL[k] || k}</option>)}</select>}
      <label className="btn outline sm" style={{ cursor: 'pointer' }}>{kind === 'photo' ? <Camera size={15} /> : <Paperclip size={15} />} {busy ? 'جارٍ الرفع…' : kind === 'photo' ? 'تصوير / إرفاق صور' : `إرفاق ${LBL[kind] || ''}`}
        <input type="file" hidden multiple={kind !== 'contract_version'} accept={kind === 'photo' ? 'image/*' : 'image/*,application/pdf'} capture={kind === 'photo' ? 'environment' : undefined} onChange={add} data-cx-upload={kind} /></label></div>
      {value.length > 0 && <div className="ops-files">{value.map((f, i) => <span key={f.file_id} className="chip">{LBL[f.kind] || f.kind}: {f.name}<button type="button" className="x" onClick={() => onChange(value.filter((_, j) => j !== i))}><X size={12} /></button></span>)}</div>}
    </div>
  );
}
const Files = ({ files }) => (files?.length ? <div className="ops-files">{files.map((f) => <a key={f.file_id} className="chip" href={fileUrl(f.file_id)} target="_blank" rel="noreferrer">{/^image/.test(f.mime) ? <Camera size={12} /> : <Paperclip size={12} />} {f.original_name || f.kind}</a>)}</div> : null);
const parseCode = (s) => { const t = String(s || '').trim(); const m = t.match(/\/x\/([a-f0-9]+)/i); return m ? m[1] : t; };
/** مسح QR بالكاميرا (BarcodeDetector) مع إدخال يدوي للرمز أو الرقم الداخلي */
export function QrScanner({ onCode, label = 'مسح QR', compact }) {
  const [open, setOpen] = useState(false); const [manual, setManual] = useState(''); const video = useRef(null); const stop = useRef(null);
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia;
  useEffect(() => {
    if (!open || !supported) return;
    let live = true, stream;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.current.srcObject = stream; await video.current.play();
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const loop = async () => { if (!live) return; try { const r = await det.detect(video.current); if (r[0]) { onCode(parseCode(r[0].rawValue)); setOpen(false); return; } } catch { /* */ } requestAnimationFrame(loop); };
        loop();
      } catch { toast('تعذر فتح الكاميرا — أدخل الرمز يدويًا', 'bad'); }
    })();
    stop.current = () => { live = false; stream?.getTracks().forEach((t) => t.stop()); };
    return () => stop.current?.();
  }, [open]);
  return (
    <>
      <button type="button" className={'btn ' + (compact ? 'sm outline' : 'primary')} data-scan onClick={() => setOpen(true)}><QrCode size={16} /> {label}</button>
      {open && <Modal title={label} onClose={() => setOpen(false)}>
        <div className="stack">
          {supported ? <video ref={video} className="qr-video" muted playsInline /> : <Alert tone="info">وجّه كاميرا الجوال إلى الملصق ليفتح الرابط تلقائيًا، أو أدخل الرمز / الرقم الداخلي هنا.</Alert>}
          <div className="row"><input className="input grow" data-scan-input placeholder="رمز QR أو الرابط أو الرقم الداخلي" value={manual} onChange={(e) => setManual(e.target.value)} /><button className="btn primary" data-scan-go onClick={() => { if (manual.trim()) { onCode(parseCode(manual)); setOpen(false); } }}>تم</button></div>
        </div>
      </Modal>}
    </>
  );
}
function Steps({ steps, status }) {
  return <ol className="cx-steps">{steps.map((s, i) => <li key={i} className={s.state}><span className="dot">{s.state === 'done' ? <CheckCircle2 size={16} /> : s.state === 'rejected' ? <XCircle size={16} /> : i + 1}</span>
    <div><b>{s.label}</b><div className="tiny muted">{s.members.join('، ')}{s.delegates.length > 0 && ` · نيابة: ${s.delegates.join('، ')}`}{s.fallback && ' (أُحيل لمدير الشركة)'}</div>
      {s.decision && <div className="tiny">{s.decision.decision_ar} — <b>{s.decision.user_name}</b>{s.decision.on_behalf_name && ` نيابة عن ${s.decision.on_behalf_name}`} · {dt(s.decision.at)}{s.decision.version && ` · النسخة ${s.decision.version}`}{s.decision.comment && ` — «${s.decision.comment}»`}</div>}</div></li>)}</ol>;
}
const Tiles = ({ tiles }) => <div className="ops-tiles">{tiles.map((t) => <button key={t.key} className={'card ops-tile ' + (t.tone || '')} data-cx-tile={t.key} onClick={() => navigate(t.to)}><span className="ico"><BarChart3 size={18} /></span><span className="lbl">{t.label}</span><b className="num">{t.value}</b></button>)}</div>;

/* ================= الرئيسية للجوال ================= */
export function CxHome() {
  const me = useMe(); const s = useApi('/cx/me'); const my = useApi('/cx/my');
  const pend = (my.data?.assets || []).filter((a) => a.pending_confirm);
  return (
    <>
      <Title sub={`${me.company.name} · ${me.role_ar}`}>أهلًا {me.user.name}</Title>
      {pend.length > 0 && <Alert tone="warn">لديك {pend.length} عهدة بانتظار تأكيد الاستلام — <L to="/cx/my">افتح «عُهدي»</L></Alert>}
      <div className="cx-quick">
        <button className="card" data-quick="new" onClick={go('/cx/requests/new')}><FilePlus2 size={26} /><b>طلب جديد</b><span className="tiny muted">عهدة، قطع غيار، شراء، إصلاح، عقد</span></button>
        <button className="card" onClick={go('/cx/my')}><Laptop size={26} /><b>عُهدي</b><span className="tiny muted">{my.data ? `${my.data.assets.length} عهدة باسمك` : '…'}</span></button>
        <button className="card" data-quick="inbox" onClick={go('/cx/approvals')}><Inbox size={26} /><b>بانتظار موافقتي</b><span className="num big">{s.data?.inbox ?? '…'}</span></button>
        {cxHas(me, 'store', 'purchase', 'workshop', 'assets') && <button className="card" data-quick="fulfil" onClick={go('/cx/requests?box=fulfil')}><Package size={26} /><b>للتنفيذ</b><span className="num big">{s.data?.fulfil ?? '…'}</span></button>}
        <button className="card" onClick={go('/cx/requests')}><ClipboardList size={26} /><b>طلباتي</b><span className="tiny muted">الحالة ومن عنده الإجراء</span></button>
        {cxHas(me, 'store', 'assets') && <div className="card cx-scan-tile"><QrCode size={26} /><b>مسح ملصق</b><QrScanner label="مسح QR" compact onCode={async (c) => { try { const r = await api('/cx/scan/' + encodeURIComponent(c)); navigate(r.to); } catch (e) { fail(e); } }} /></div>}
      </div>
    </>
  );
}
export function CxScanRoute({ token }) {
  const [err, setErr] = useState(null);
  useEffect(() => { api('/cx/scan/' + token).then((r) => navigate(r.to, true)).catch(setErr); }, [token]);
  return err ? <Alert tone="bad">{err.message}</Alert> : <Spinner />;
}

/* ================= عُهدي ================= */
export function CxMy() {
  const me = useMe(); const r = useApi('/cx/my'); const [modal, setModal] = useState(null);
  if (r.loading) return <Spinner />;
  const confirm = async (a, decision) => {
    const note = decision === 'dispute' ? prompt('اكتب الاختلاف في الحالة أو الملحقات') : null; if (decision === 'dispute' && !note) return;
    try { await api(`/cx/asset-moves/${a.last_move.id}/confirm`, { method: 'POST', body: { decision, note } }); toast(decision === 'confirm' ? 'تم تأكيد الاستلام' : 'أُبلغ مسؤول العُهد'); r.reload(); } catch (e) { fail(e); }
  };
  return (
    <>
      <Title sub="العُهد المسجلة باسمك — أكد الاستلام أو أبلغ عن اختلاف، واطلب الإرجاع أو النقل">عُهدي</Title>
      <div className="row mb"><button className="btn primary" onClick={go('/cx/requests/new?type=custody_new')}><Plus size={16} /> طلب عهدة</button><L to={`/cx/clearance/${me.current_membership}`}>كشف إخلاء الطرف</L></div>
      {!r.data.assets.length ? <Empty>لا توجد عُهد باسمك</Empty> : <div className="cx-cards">{r.data.assets.map((a) => (
        <div key={a.id} className="card cx-asset" data-my-asset={a.code}>
          <div className="row"><Laptop size={20} color="var(--brand)" /><div className="grow"><b>{a.name}</b><div className="tiny muted num">{a.code}{a.serial && ` · S/N ${a.serial}`}</div></div><Chip tone={AS_TONE[a.status]}>{a.status_ar}</Chip></div>
          <div className="small">الحالة: {a.condition || '—'}{a.accessories && ` · الملحقات: ${a.accessories}`}</div>
          {a.due_back_on && <div className={'tiny ' + (a.overdue ? '' : 'muted')} style={a.overdue ? { color: 'var(--bad)' } : null}>موعد الإرجاع {a.due_back_on}{a.overdue && ' — متأخرة'}</div>}
          {a.last_move?.confirm_status === 'pending' && <div className="row"><button className="btn sm outline-good" data-confirm={a.code} onClick={() => confirm(a, 'confirm')}><CheckCircle2 size={14} /> تأكيد الاستلام</button><button className="btn sm" onClick={() => confirm(a, 'dispute')}>الإبلاغ عن اختلاف</button></div>}
          <div className="row"><button className="btn sm outline" onClick={go(`/cx/requests/new?type=custody_return&asset_id=${a.id}`)}><Undo2 size={14} /> طلب إرجاع</button><button className="btn sm outline" onClick={go(`/cx/requests/new?type=custody_transfer&asset_id=${a.id}`)}><ArrowLeftRight size={14} /> طلب نقل</button><L to={`/cx/assets/${a.id}`}>السجل</L></div>
        </div>))}</div>}
      {r.data.requests.length > 0 && <Card title="طلبات العُهد" icon={ic(ClipboardList)}>{r.data.requests.map((x) => <div key={x.id} className="row cx-line"><L to={`/cx/requests/${x.id}`}><b className="num">{x.no}</b></L><span>{x.type_ar} — {x.title}</span><div className="grow" /><Chip tone={RQ_TONE[x.status]}>{x.status_ar}</Chip></div>)}</Card>}
    </>
  );
}
export function CxClearance({ mid }) {
  const r = useApi(`/cx/clearance/${mid}`);
  if (r.loading) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const d = r.data; const row = (x) => <tr key={x.asset_id}><td><L to={`/cx/assets/${x.asset_id}`}>{x.code}</L></td><td>{x.name}</td><td>{x.type_ar}</td><td className="num">{x.serial || '—'}</td><td>{x.issued_move ? <a href={`/api/cx/asset-moves/${x.issued_move.id}/print?token=${auth.token}`} target="_blank" rel="noreferrer">{x.issued_move.no}</a> : '—'} <span className="tiny muted">{dOnly(x.issued_move?.at)}</span></td><td>{x.return_move ? <><a href={`/api/cx/asset-moves/${x.return_move.id}/print?token=${auth.token}`} target="_blank" rel="noreferrer">{x.return_move.no}</a> <span className="tiny muted">{x.return_kind_ar} · {dOnly(x.return_move.at)}</span></> : '—'}</td><td>{x.status_ar}</td></tr>;
  return (
    <>
      <Title sub={`${d.employee.name} · ${d.employee.email} · أُعدّ ${dt(d.at)}`}>كشف إخلاء طرف</Title>
      <div className="row mb no-print"><Chip tone={d.cleared ? 'good' : 'bad'}>{d.cleared ? 'لا توجد عُهد باسمه — مُخلى الطرف' : `${d.held.length} عهدة لا تزال باسمه`}</Chip><div className="grow" /><button className="btn outline" onClick={() => print()}><Printer size={15} /> طباعة / PDF</button></div>
      {[['عُهد لا تزال باسمه', d.held], ['عُهد أعادها', d.returned]].map(([t, rows]) => <Card key={t} title={`${t} (${rows.length})`}>{!rows.length ? <Empty>لا يوجد</Empty> : <div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>الأصل</th><th>النوع</th><th>S/N</th><th>محضر التسليم</th><th>محضر الإرجاع</th><th>الحالة الآن</th></tr></thead><tbody>{rows.map(row)}</tbody></table></div>}</Card>)}
    </>
  );
}

/* ================= العُهد والأصول ================= */
export function CxAssets() {
  const me = useMe(); const path = usePath(); const [f, setF] = useState(query()); useEffect(() => setF(query()), [path]);
  const r = useApi('/cx/assets?' + qs(f), [qs(f)]); const lk = useApi('/cx/lookups');
  const [sel, setSel] = useState([]); const [modal, setModal] = useState(null);
  const set = (k, v) => { const nf = { ...f, [k]: v }; setF(nf); navigate('/cx/assets?' + qs(nf), true); };
  const manage = cxHas(me, 'assets');
  return (
    <>
      <Title sub="أصول الشركة: رقم الأصل، النوع، الفرع والمشروع أو الموقع، الرقم التسلسلي، الحالة، والمسؤول الحالي — ولكل أصل رمز QR">الأصول</Title>
      <div className="row mb no-print">
        {manage && <><button className="btn primary" data-add-asset onClick={() => setModal('new')}><Plus size={16} /> إضافة أصل</button>
          <a className="btn outline" data-template href={`/api/cx/import/assets/template?token=${auth.token}`}><FileSpreadsheet size={16} /> تحميل نموذج Excel</a>
          <button className="btn outline" data-import onClick={() => setModal('import')}><Upload size={16} /> رفع ملف الأصول</button></>}
        {sel.length > 0 && <a className="btn outline" target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?kind=asset&ids=${sel.join(',')}&token=${auth.token}`}><Printer size={16} /> طباعة {sel.length} ملصق QR (PDF)</a>}
        <div className="grow" /><QrScanner compact label="مسح ملصق" onCode={async (c) => { try { navigate((await api('/cx/scan/' + encodeURIComponent(c))).to); } catch (e) { fail(e); } }} />
      </div>
      <div className="card filters row">
        <div className="tk-search grow"><Search size={16} /><input className="input" placeholder="الرقم، الاسم، التسلسلي، الموظف" value={f.q || ''} onChange={(e) => set('q', e.target.value)} /></div>
        <select className="input" value={f.status || ''} onChange={(e) => set('status', e.target.value)}><option value="">كل الحالات</option>{['available', 'assigned', 'maintenance', 'review', 'damaged', 'lost'].map((k) => <option key={k} value={k}>{({ available: 'متاحة', assigned: 'مسلّمة', maintenance: 'في الصيانة', review: 'تحت المراجعة', damaged: 'تالفة', lost: 'مفقودة' })[k]}</option>)}</select>
        <select className="input" value={f.type || ''} onChange={(e) => set('type', e.target.value)}><option value="">كل الأنواع</option>{Object.entries(lk.data?.asset_types || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={!!f.overdue} onChange={(e) => set('overdue', e.target.checked ? '1' : '')} /> متأخرة عن الإرجاع</label>
      </div>
      {r.loading ? <Spinner /> : !r.data?.length ? <Empty>لا توجد أصول</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr>{manage && <th className="no-print"><input type="checkbox" checked={sel.length === r.data.length} onChange={(e) => setSel(e.target.checked ? r.data.map((a) => a.id) : [])} /></th>}<th>الرقم</th><th>الأصل</th><th>النوع</th><th>S/N</th><th>الفرع / الموقع</th><th>الحالة</th><th>المسؤول الحالي</th></tr></thead>
        <tbody>{r.data.map((a) => <tr key={a.id} className="click" data-asset-row={a.code} onClick={() => navigate(`/cx/assets/${a.id}`)}>{manage && <td className="no-print" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.includes(a.id)} onChange={() => setSel(sel.includes(a.id) ? sel.filter((x) => x !== a.id) : [...sel, a.id])} /></td>}
          <td className="num"><b>{a.code}</b></td><td>{a.name}</td><td>{a.type_ar}</td><td className="num small">{a.serial || '—'}</td><td className="small">{a.branch_name || '—'}{a.location && ` · ${a.location}`}{a.warehouse_name && ` · ${a.warehouse_name}`}</td>
          <td><Chip tone={AS_TONE[a.status]}>{a.status_ar}</Chip>{a.overdue && <div className="tiny" style={{ color: 'var(--bad)' }}>متأخرة ({a.due_back_on})</div>}{a.pending_confirm && <div className="tiny muted">بانتظار تأكيد الموظف</div>}</td><td>{a.holder_name || '—'}</td></tr>)}</tbody></table></div></div>}
      {modal === 'new' && <AssetForm lk={lk.data} onClose={() => setModal(null)} onDone={(id) => { setModal(null); navigate(`/cx/assets/${id}?new=1`); }} />}
      {modal === 'import' && <AssetImport onClose={() => { setModal(null); r.reload(); }} />}
    </>
  );
}
function AssetForm({ lk, onClose, onDone }) {
  const [b, setB] = useState({ type: 'laptop', condition: 'جيدة' }); const [files, setFiles] = useState([]); const [more, setMore] = useState(false); const [busy, setBusy] = useState(false); const set = (k, v) => setB({ ...b, [k]: v });
  const site = b.site || '';
  const save = async () => {
    setBusy(true);
    try { const proj = lk?.projects.find((p) => p.id === site); const r = await api('/cx/assets', { method: 'POST', body: { ...b, project_id: proj ? proj.id : undefined, location: proj ? b.location : (site && !proj ? site : b.location), files } }); toast(`أُضيف ${r.code} وصدر له رمز QR`); onDone(r.id); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <Modal title="إضافة أصل" onClose={onClose} footer={<button className="btn primary" disabled={busy} data-save-asset onClick={save}>حفظ وإصدار QR</button>}>
      <div className="grid g2">
        <Field label="رقم الأصل *"><input className="input num" name="code" value={b.code || ''} onChange={(e) => set('code', e.target.value)} /></Field><Field label="اسم الأصل *"><input className="input" name="name" value={b.name || ''} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="النوع *"><select className="input" name="type" value={b.type} onChange={(e) => set('type', e.target.value)}>{Object.entries(lk?.asset_types || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="الفرع"><select className="input" name="branch_id" value={b.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)}><option value="">—</option>{lk?.branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="المشروع أو الموقع"><input className="input" name="site" list="cx-sites" value={lk?.projects.find((p) => p.id === site) ? `${lk.projects.find((p) => p.id === site).code}` : site} onChange={(e) => { const p = lk?.projects.find((x) => x.code === e.target.value); set('site', p ? p.id : e.target.value); }} />
          <datalist id="cx-sites">{lk?.projects.filter((p) => !b.branch_id || p.branch_id === b.branch_id).map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}</datalist></Field>
        <Field label="الرقم التسلسلي (إن وجد)"><input className="input num" name="serial" value={b.serial || ''} onChange={(e) => set('serial', e.target.value)} /></Field>
      </div>
      <button type="button" className="btn sm" onClick={() => setMore(!more)}>{more ? 'إخفاء' : 'تفاصيل إضافية (الحالة، الملحقات، القيمة، الصور)'}</button>
      {more && <><div className="grid g2">
        <Field label="الحالة الفنية"><input className="input" value={b.condition} onChange={(e) => set('condition', e.target.value)} /></Field><Field label="الملحقات"><input className="input" value={b.accessories || ''} onChange={(e) => set('accessories', e.target.value)} /></Field>
        <Field label="القيمة (ر.س)"><input className="input" type="number" value={b.value || ''} onChange={(e) => set('value', e.target.value)} /></Field><Field label="المستودع"><select className="input" value={b.warehouse_id || ''} onChange={(e) => set('warehouse_id', e.target.value)}><option value="">—</option>{lk?.warehouses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      </div><Uploader value={files} onChange={setFiles} /></>}
    </Modal>
  );
}
/** رفع الأصول من Excel: معاينة الصحيح والمكرر والخاطئ، تنزيل ملف الأخطاء، اعتماد الصحيح، ثم طباعة رموز الدفعة PDF */
function AssetImport({ onClose }) {
  const [file, setFile] = useState(null); const [chk, setChk] = useState(null); const [done, setDone] = useState(null); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [view, setView] = useState('all');
  const form = () => { const fd = new FormData(); fd.append('file', file); return fd; };
  const check = async (f) => { setBusy(true); setErr(null); setChk(null); try { const fd = new FormData(); fd.append('file', f); setChk(await api('/cx/import/assets/check', { method: 'POST', form: fd })); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const commit = async () => { setBusy(true); try { setDone(await api('/cx/import/assets/commit', { method: 'POST', form: form() })); } catch (e) { fail(e); } finally { setBusy(false); } };
  const errors = async () => { try { const r = await fetch('/api/cx/import/assets/errors', { method: 'POST', body: form(), headers: { Authorization: 'Bearer ' + auth.token } }); if (!r.ok) throw new Error((await r.json()).error); const blob = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'أخطاء رفع الأصول.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } catch (e) { fail(e); } };
  const rows = chk ? chk.rows.filter((r) => view === 'all' || r.status === view) : [];
  return (
    <Modal title="رفع ملف الأصول" onClose={onClose} wide>
      {done ? <div className="stack" data-import-done>
        <Alert tone="good">أُنشئ <b>{done.created}</b> أصلًا وصدر لكل أصل رمز QR مستقل.{done.duplicate > 0 && ` تُخطي ${done.duplicate} مكرر.`}{done.error > 0 && ` ولم يُعتمد ${done.error} صف به أخطاء.`}</Alert>
        {done.created > 0 && <div className="row"><a className="btn primary" data-print-batch target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?batch=${done.batch}&token=${auth.token}`}><Printer size={16} /> طباعة رموز الأصول المضافة</a><a className="btn outline" href={`/api/cx/labels.pdf?batch=${done.batch}&download=1&token=${auth.token}`}><QrCode size={16} /> تنزيل PDF ({done.created} ملصق)</a></div>}
        <button className="btn" onClick={onClose}>إغلاق</button></div>
      : <div className="stack">
        <div className="row"><a className="btn outline" href={`/api/cx/import/assets/template?token=${auth.token}`}><FileSpreadsheet size={15} /> تحميل نموذج Excel</a><span className="tiny muted">حتى 500 أصل في الملف الواحد (دون صف العناوين). الأعمدة: رقم الأصل، اسم الأصل، النوع، الفرع، المشروع أو الموقع، الرقم التسلسلي.</span></div>
        <label className="scan" style={{ display: 'block', cursor: 'pointer', padding: 18 }}><Upload size={24} color="var(--brand)" /><div>{file ? file.name : 'اختر ملف Excel (.xlsx)'}</div>
          <input type="file" hidden accept=".xlsx" data-import-file onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { setFile(f); setDone(null); check(f); } }} /></label>
        {busy && <Spinner />}
        {err && <Alert tone="bad"><b data-import-error>{err}</b></Alert>}
        {chk && <>
          <div className="row" data-summary>{[['all', `الكل ${chk.summary.total}`, ''], ['new', `صحيحة ${chk.summary.new}`, 'good'], ['duplicate', `مكررة ${chk.summary.duplicate}`, 'warn'], ['error', `خاطئة ${chk.summary.error}`, 'bad']].map(([k, l, t]) => <button key={k} type="button" className={'chip ' + t + (view === k ? ' on' : '')} style={view === k ? { outline: '2px solid currentColor' } : null} onClick={() => setView(k)}>{l}</button>)}</div>
          <div className="tscroll" style={{ maxHeight: 340 }}><table className="t"><thead><tr><th>الصف</th><th>رقم الأصل</th><th>اسم الأصل</th><th>النوع</th><th>الفرع</th><th>المشروع / الموقع</th><th>S/N</th><th>النتيجة</th></tr></thead>
            <tbody>{rows.slice(0, 500).map((r) => <tr key={r.row} data-irow={r.status}><td className="num">{r.row}</td><td className="num">{r.data.code || '—'}</td><td>{r.data.name || '—'}</td><td>{r.data.type_label || '—'}</td><td className="small">{r.data.branch || '—'}</td><td className="small">{r.data.site || '—'}</td><td className="num small">{r.data.serial || '—'}</td>
              <td><Chip tone={{ new: 'good', duplicate: 'warn', error: 'bad' }[r.status]}>{{ new: 'صحيح', duplicate: 'مكرر', error: 'خطأ' }[r.status]}</Chip> <span className="tiny">{[r.existing, ...r.errors].filter(Boolean).join('؛ ')}</span></td></tr>)}</tbody></table></div>
          <div className="row">
            <button className="btn primary" disabled={!chk.summary.new || busy} data-commit onClick={commit}>اعتماد الصفوف الصحيحة ({chk.summary.new}) وإصدار رموز QR</button>
            {(chk.summary.error + chk.summary.duplicate) > 0 && <button className="btn outline" data-errors onClick={errors}><FileSpreadsheet size={15} /> تنزيل ملف الأخطاء ({chk.summary.error + chk.summary.duplicate})</button>}
          </div></>}
      </div>}
    </Modal>
  );
}
function ImportModal({ kind, onClose }) {
  const [file, setFile] = useState(null); const [chk, setChk] = useState(null); const [done, setDone] = useState(null);
  const send = async (commit) => { try { const fd = new FormData(); fd.append('file', file); const r = await api(`/cx/import/${kind}/${commit ? 'commit' : 'check'}`, { method: 'POST', form: fd }); commit ? setDone(r) : setChk(r); } catch (e) { fail(e); } };
  return (
    <Modal title={kind === 'assets' ? 'استيراد العُهد من Excel' : 'استيراد الأصناف من Excel'} onClose={onClose} wide>
      {done ? <><Alert tone="good">أُضيف {done.created} سجل وصدر لكل منها QR.</Alert><button className="btn primary" onClick={onClose}>تم</button></> : <div className="stack">
        <a className="btn" href={`/api/cx/import/${kind}/template?token=${auth.token}`}><FileSpreadsheet size={15} /> نموذج Excel</a>
        <input type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files[0]); setChk(null); }} />
        {!chk ? <button className="btn primary" disabled={!file} onClick={() => send(false)}>معاينة</button> : <>
          <div className="row"><Chip>الصفوف {chk.summary.total}</Chip><Chip tone="good">جديد {chk.summary.new}</Chip><Chip tone="warn">مكرر {chk.summary.duplicate}</Chip><Chip tone="bad">أخطاء {chk.summary.error}</Chip></div>
          <div className="tscroll" style={{ maxHeight: 320 }}><table className="t"><thead><tr><th>الصف</th><th>الرقم</th><th>الاسم</th><th>النتيجة</th></tr></thead><tbody>{chk.rows.map((r) => <tr key={r.row}><td className="num">{r.row}</td><td className="num">{r.data.code}</td><td>{r.data.name}</td><td><Chip tone={{ new: 'good', duplicate: 'warn', error: 'bad' }[r.status]}>{{ new: 'جديد', duplicate: 'مكرر', error: 'خطأ' }[r.status]}</Chip> <span className="tiny">{r.existing}{r.errors.join('، ')}</span></td></tr>)}</tbody></table></div>
          <button className="btn primary" disabled={!chk.summary.new} onClick={() => send(true)}>اعتماد {chk.summary.new} سجل جديد</button></>}
      </div>}
    </Modal>
  );
}
export function CxAsset({ id }) {
  const me = useMe(); const r = useApi(`/cx/assets/${id}`, [id]); const lk = useApi('/cx/lookups'); const [act, setAct] = useState(null);
  if (r.loading && !r.data) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const d = r.data, a = d.asset;
  const confirm = async (decision) => { const note = decision === 'dispute' ? prompt('اكتب الاختلاف') : null; if (decision === 'dispute' && !note) return; try { await api(`/cx/asset-moves/${d.my_pending.id}/confirm`, { method: 'POST', body: { decision, note } }); toast('تم'); r.reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub={`${a.type_ar} · ${a.code}${a.serial ? ' · S/N ' + a.serial : ''}`}>{a.name}</Title>
      <div className="card ops-head">
        <div className="grow"><Chip tone={AS_TONE[a.status]}>{a.status_ar}</Chip>
          <dl className="tk-dl mt"><dt>المسؤول الحالي</dt><dd>{a.holder_name || '—'}</dd><dt>الفرع / الموقع</dt><dd>{[a.branch_name, a.project_code, a.location, a.warehouse_name].filter(Boolean).join(' · ') || '—'}</dd><dt>الحالة الفنية</dt><dd>{a.condition || '—'}</dd><dt>الملحقات</dt><dd>{a.accessories || '—'}</dd>{a.due_back_on && <><dt>موعد الإرجاع</dt><dd>{a.due_back_on}{a.overdue && ' — متأخرة'}</dd></>}{a.value_sar != null && <><dt>القيمة</dt><dd>{sar(a.value_sar)}</dd></>}</dl>
          <Files files={d.files} /></div>
        <div className="stack" style={{ minWidth: 200 }}>
          {d.my_pending && <><button className="btn outline-good" onClick={() => confirm('confirm')}><CheckCircle2 size={15} /> تأكيد الاستلام</button><button className="btn" onClick={() => confirm('dispute')}>الإبلاغ عن اختلاف</button></>}
          {d.actions.map((x) => <button key={x.key} className="btn outline" data-asset-act={x.key} onClick={() => setAct(x.key)}>{x.label}</button>)}
        </div>
      </div>
      {d.can_manage && <div className={'card cx-qr' + (query().new ? ' fresh' : '')} data-qr-card>
        {query().new && <Alert tone="good">أُضيف الأصل وصدر له رمز QR — اطبع الملصق وألصقه على الأصل.</Alert>}
        <div className="cx-qr-body">
          <div className="cx-qr-label"><img src={`/api/cx/assets/${a.id}/qr.svg?token=${auth.token}`} alt={`QR ${a.code}`} data-qr-img /><b>{a.name}</b><span className="num">{a.code}</span></div>
          <div className="stack">
            <div className="small muted">الرمز ثابت لهذا الأصل؛ إعادة الطباعة تستخدم نفس الرمز. عند المسح يفتح سجل الأصل حسب صلاحية المستخدم.</div>
            <a className="btn primary" data-label-download href={`/api/cx/labels.pdf?ids=${a.id}&single=1&download=1&token=${auth.token}`}><QrCode size={15} /> تحميل الملصق</a>
            <a className="btn outline" data-label-print target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?ids=${a.id}&single=1&token=${auth.token}`}><Printer size={15} /> طباعة الملصق</a>
            <a className="btn sm" target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?ids=${a.id}&token=${auth.token}`}>ورقة A4 (ملصقات 63.5×38.1 مم)</a>
          </div>
        </div>
      </div>}
      <Card title="سجل الحركات" icon={ic(History)}>
        <div className="stack">{d.moves.map((m) => <div key={m.id} className="ops-req" data-move={m.no}>
          <div className="row"><b className="num">{m.no}</b><Chip>{m.kind_ar}</Chip>{m.confirm_status && <Chip tone={{ pending: 'warn', confirmed: 'good', disputed: 'bad' }[m.confirm_status]}>{{ pending: 'بانتظار تأكيد الموظف', confirmed: 'أكد الموظف الاستلام', disputed: 'أُبلغ عن اختلاف' }[m.confirm_status]}</Chip>}<div className="grow" /><span className="num tiny muted">{dt(m.at)}</span>
            {['issue', 'return', 'transfer'].includes(m.kind) && <a className="btn sm outline" target="_blank" rel="noreferrer" href={`/api/cx/asset-moves/${m.id}/print?token=${auth.token}`}><Printer size={13} /> محضر PDF</a>}</div>
          <div className="small">{m.kind === 'return' ? <>من <b>{m.from_name || m.handed_by}</b> إلى <b>{m.received_by}</b></> : m.to_name ? <>{m.from_name ? <>من <b>{m.from_name}</b> </> : 'سلّمه '}{m.kind !== 'issue' && !m.from_name ? '' : ''}إلى <b>{m.to_name}</b> · المسلّم {m.handed_by}</> : `بواسطة ${m.by_name}`}</div>
          <div className="tiny muted">الحالة {m.status_before_ar || '—'} ← {m.status_after_ar} · الفنية: {m.condition_before || '—'} ← {m.condition_after || '—'}{m.accessories && ` · الملحقات: ${m.accessories}`}{m.request_no && ` · الطلب ${m.request_no}`}</div>
          {m.note && <div className="tiny">{m.note}</div>}{m.dispute_note && <div className="tiny" style={{ color: 'var(--bad)' }}>الاختلاف: {m.dispute_note}</div>}<Files files={m.files} />
        </div>)}</div>
      </Card>
      {act && <AssetActionModal act={act} d={d} lk={lk.data} onClose={() => setAct(null)} onDone={(m) => { toast(m); setAct(null); r.reload(); }} />}
    </>
  );
}
function AssetActionModal({ act, d, lk, onClose, onDone, request }) {
  const a = d?.asset || {};
  const [b, setB] = useState({ condition: a.condition || '', accessories: a.accessories || '', to_type: 'employee', to_id: request?.requester_membership_id || '', result: 'available', request_id: request?.id || (d?.open_requests?.[0]?.id || '') }); const [files, setFiles] = useState([]);
  const set = (k, v) => setB({ ...b, [k]: v });
  const LBL = { issue: 'تسليم عهدة', transfer: 'نقل عهدة', return: 'استلام مرتجع', maintenance: 'إرسال للصيانة', maintenance_back: 'عودة من الصيانة', lost: 'تسجيل فقد', damaged: 'تسجيل تلف', review_close: 'إغلاق المراجعة' };
  const save = async () => { try { const r = await api(`/cx/assets/${a.id}/action`, { method: 'POST', body: { ...b, action: act, files, request_id: b.request_id || undefined } }); onDone(`${LBL[act]} — ${r.no}`); } catch (e) { fail(e); } };
  return (
    <Modal title={`${LBL[act]} — ${a.code}`} onClose={onClose} footer={<button className="btn primary" data-asset-save onClick={save}>حفظ</button>}>
      <div className="stack">
        {['issue', 'transfer'].includes(act) && !request && <>
          {d.open_requests?.length > 0 && <Field label="الطلب المعتمد"><select className="input" value={b.request_id} onChange={(e) => set('request_id', e.target.value)}><option value="">بدون طلب</option>{d.open_requests.map((x) => <option key={x.id} value={x.id}>{x.no} — {x.type_ar} — {x.title}</option>)}</select></Field>}
          {!b.request_id && <div className="grid g2"><Field label="إلى"><select className="input" value={b.to_type} onChange={(e) => set('to_type', e.target.value)}><option value="employee">موظف</option><option value="project">مشروع</option></select></Field>
            <Field label={b.to_type === 'employee' ? 'الموظف' : 'المشروع'}><select className="input" value={b.to_id} onChange={(e) => set('to_id', e.target.value)}><option value="">اختر</option>{(b.to_type === 'employee' ? lk?.members : lk?.projects)?.map((x) => <option key={x.id} value={x.id}>{x.name || x.code}</option>)}</select></Field></div>}
        </>}
        {act === 'return' && <Field label="نتيجة الفحص"><select className="input" value={b.result} onChange={(e) => set('result', e.target.value)}><option value="available">سليمة — متاحة</option><option value="maintenance">تحتاج صيانة</option><option value="review">عليها اختلاف يحتاج مراجعة</option></select></Field>}
        <Field label={act === 'return' ? 'حالة الأصل عند الإرجاع *' : 'الحالة الفنية'}><input className="input" name="condition" value={b.condition} onChange={(e) => set('condition', e.target.value)} /></Field>
        {['issue', 'transfer', 'return'].includes(act) && <Field label="الملحقات"><input className="input" value={b.accessories} onChange={(e) => set('accessories', e.target.value)} /></Field>}
        {act === 'issue' && <Field label="موعد الإرجاع (اختياري)"><input className="input" type="date" value={b.due_back_on || ''} onChange={(e) => set('due_back_on', e.target.value)} /></Field>}
        {['maintenance', 'lost', 'damaged', 'review_close', 'maintenance_back'].includes(act) && <Field label="السبب / الملاحظة"><textarea className="input" rows={2} value={b.note || ''} onChange={(e) => set('note', e.target.value)} /></Field>}
        <Uploader value={files} onChange={setFiles} />
      </div>
    </Modal>
  );
}

/* ================= المستودعات وقطع الغيار ================= */
export function CxStock() {
  const me = useMe(); const path = usePath(); const tab = query().tab || 'items';
  const setTab = (t) => navigate('/cx/stock?tab=' + t, true);
  return (
    <>
      <Title sub="أرصدة كل مستودع، الاستلام والصرف والتحويل والمرتجع والجرد، وربط القطع بأوامر الورشة">المستودعات وقطع الغيار</Title>
      <div className="tabs">{[['items', 'الأصناف والأرصدة'], ['moves', 'الحركات'], ['wo', 'أوامر الورشة'], ['fulfil', 'طلبات للتنفيذ']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'items' && <Items />}{tab === 'moves' && <Moves />}{tab === 'wo' && <WorkOrders />}{tab === 'fulfil' && <RequestList box="fulfil" />}
    </>
  );
}
function Items() {
  const me = useMe(); const [f, setF] = useState({ low: query().low || '' }); const r = useApi('/cx/items?' + qs(f), [qs(f)]); const [sel, setSel] = useState([]); const [modal, setModal] = useState(null);
  return (
    <>
      <div className="row mb">{cxHas(me, 'store') && <><button className="btn primary" onClick={() => setModal('new')}><Plus size={16} /> صنف جديد</button><button className="btn outline" onClick={() => setModal('import')}><Upload size={16} /> استيراد Excel</button></>}
        {sel.length > 0 && <a className="btn outline" target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?kind=item&ids=${sel.join(',')}&token=${auth.token}`}><Printer size={16} /> طباعة {sel.length} ملصق</a>}
        <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={!!f.low} onChange={(e) => setF({ ...f, low: e.target.checked ? '1' : '' })} /> منخفضة المخزون فقط</label>
        <div className="grow" /><QrScanner compact label="مسح ملصق" onCode={async (c) => { try { navigate((await api('/cx/scan/' + encodeURIComponent(c))).to); } catch (e) { fail(e); } }} /></div>
      {r.loading ? <Spinner /> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th><input type="checkbox" onChange={(e) => setSel(e.target.checked ? r.data.map((x) => x.id) : [])} /></th><th>الرمز</th><th>الصنف</th><th>الأرصدة حسب المستودع</th><th>الإجمالي</th><th>الحد الأدنى</th><th>تكلفة الوحدة</th></tr></thead>
        <tbody>{r.data.map((i) => <tr key={i.id} className="click" data-item-row={i.code} onClick={() => navigate(`/cx/stock/items/${i.id}`)}><td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.includes(i.id)} onChange={() => setSel(sel.includes(i.id) ? sel.filter((x) => x !== i.id) : [...sel, i.id])} /></td>
          <td className="num"><b>{i.code}</b></td><td>{i.name}{i.tracking === 'serial' && <div className="tiny muted">برقم تسلسلي — QR لكل وحدة</div>}</td><td className="small">{i.stock.map((s) => `${s.warehouse}: ${n(s.qty)}`).join(' · ') || '—'}</td>
          <td className="num"><b style={i.low ? { color: 'var(--bad)' } : null}>{n(i.total)}</b> <span className="tiny muted">{i.unit}</span>{i.low && <div className="tiny" style={{ color: 'var(--bad)' }}>منخفض</div>}</td><td className="num">{n(i.min_qty)}</td><td className="num small">{sar(i.unit_cost_halalas / 100)}</td></tr>)}</tbody></table></div></div>}
      {modal === 'new' && <ItemForm onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
      {modal === 'import' && <ImportModal kind="items" onClose={() => { setModal(null); r.reload(); }} />}
    </>
  );
}
function ItemForm({ onClose, onDone }) {
  const [b, setB] = useState({ unit: 'حبة', tracking: 'qty', min_qty: 0 }); const set = (k, v) => setB({ ...b, [k]: v });
  const save = async () => { try { await api('/cx/items', { method: 'POST', body: b }); toast('أُضيف الصنف وصدر له QR'); onDone(); } catch (e) { fail(e); } };
  return <Modal title="صنف جديد" onClose={onClose} footer={<button className="btn primary" onClick={save}>حفظ</button>}><div className="grid g2">
    <Field label="الرمز *"><input className="input" onChange={(e) => set('code', e.target.value)} /></Field><Field label="الاسم *"><input className="input" onChange={(e) => set('name', e.target.value)} /></Field>
    <Field label="الوحدة"><input className="input" value={b.unit} onChange={(e) => set('unit', e.target.value)} /></Field><Field label="التتبع"><select className="input" value={b.tracking} onChange={(e) => set('tracking', e.target.value)}><option value="qty">بالكمية (QR للصنف/الموقع)</option><option value="serial">برقم تسلسلي (QR لكل وحدة)</option></select></Field>
    <Field label="الحد الأدنى"><input className="input" type="number" value={b.min_qty} onChange={(e) => set('min_qty', e.target.value)} /></Field><Field label="تكلفة الوحدة (ر.س)"><input className="input" type="number" onChange={(e) => set('unit_cost', e.target.value)} /></Field></div></Modal>;
}
export function CxItem({ id }) {
  const me = useMe(); const r = useApi(`/cx/items/${id}`, [id]); const lk = useApi('/cx/lookups'); const [mv, setMv] = useState(null);
  if (r.loading && !r.data) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const { item: i, moves, serials, warehouses } = r.data; const hl = query().serial;
  return (
    <>
      <Title sub={`${i.code} · ${i.unit} · ${i.tracking === 'serial' ? 'برقم تسلسلي' : 'بالكمية'}`}>{i.name}</Title>
      <div className="ops-tiles">{i.stock.map((s) => <div key={s.warehouse_id} className="card ops-tile"><span className="ico"><Warehouse size={18} /></span><span className="lbl">{s.warehouse}</span><b className="num" data-stock={s.warehouse_id}>{n(s.qty)}</b></div>)}<div className={'card ops-tile ' + (i.low ? 'bad' : 'good')}><span className="ico"><Package size={18} /></span><span className="lbl">الإجمالي (الحد الأدنى {n(i.min_qty)})</span><b className="num">{n(i.total)}</b></div></div>
      {cxHas(me, 'store') && <div className="row mb">{[['receive', 'استلام'], ['issue', 'صرف'], ['transfer', 'تحويل'], ['return', 'مرتجع'], ['count', 'جرد']].map(([k, l]) => <button key={k} className={'btn ' + (k === 'issue' ? 'primary' : 'outline')} data-stock-act={k} onClick={() => setMv(k)}>{l}</button>)}
        <a className="btn" target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?kind=item&ids=${i.id}&token=${auth.token}`}><QrCode size={15} /> ملصق الصنف</a>
        {serials.length > 0 && <a className="btn" target="_blank" rel="noreferrer" href={`/api/cx/labels.pdf?kind=serial&ids=${serials.map((s) => s.id).join(',')}&token=${auth.token}`}><QrCode size={15} /> ملصقات الوحدات ({serials.length})</a>}</div>}
      {serials.length > 0 && <Card title="الوحدات المرقّمة">{<div className="tscroll"><table className="t"><thead><tr><th>الرقم التسلسلي</th><th>الحالة</th><th>المستودع / الأصل</th></tr></thead><tbody>{serials.map((s) => <tr key={s.id} className={hl === s.id ? 'sel' : ''}><td className="num">{s.serial}</td><td><Chip tone={s.status === 'in_stock' ? 'good' : 'brand'}>{({ in_stock: 'بالمستودع', issued: 'مصروفة', installed: 'مركّبة', returned: 'مرتجعة', scrapped: 'مستبعدة' })[s.status]}</Chip></td><td className="small">{s.warehouse_name || s.target_label || '—'}</td></tr>)}</tbody></table></div>}</Card>}
      <Card title="حركات الصنف" icon={ic(History)}><MovesTable rows={moves} /></Card>
      {mv && <StockMoveModal kind={mv} item={i} serials={serials} warehouses={warehouses} lk={lk.data} onClose={() => setMv(null)} onDone={(m) => { toast(m); setMv(null); r.reload(); }} />}
    </>
  );
}
function StockMoveModal({ kind, item, serials, warehouses, lk, onClose, onDone }) {
  const ops = warehouses.filter((w) => w.can_operate);
  const [b, setB] = useState({ warehouse_id: ops[0]?.id || '', qty: '', link: 'wo' }); const set = (k, v) => setB({ ...b, [k]: v }); const key = useMemo(() => opId(), []);
  const LBL = { receive: 'استلام', issue: 'صرف', transfer: 'تحويل', return: 'مرتجع', count: 'تسوية جرد' };
  const save = async () => {
    const [tt, ti] = (b.target || '').split(':');
    try { const r = await api('/cx/moves', { method: 'POST', body: { kind, item_id: item.id, warehouse_id: b.warehouse_id, to_warehouse_id: b.to_warehouse_id, qty: b.qty, serial: b.serial, serial_id: b.serial_id, unit_cost: b.unit_cost, work_order_id: b.link === 'wo' ? b.work_order_id : undefined, target_type: b.link === 'target' ? tt : undefined, target_id: b.link === 'target' ? ti : undefined, note: b.note, received_by: b.received_by, op_key: key } });
      onDone(`${LBL[kind]} ${r.no}: الرصيد ${n(r.before)} ← ${n(r.after)}`); } catch (e) { fail(e); }
  };
  return (
    <Modal title={`${LBL[kind]} — ${item.name}`} onClose={onClose} footer={<button className="btn primary" data-move-save onClick={save}>تنفيذ</button>}>
      <div className="stack">
        <Field label={kind === 'receive' || kind === 'return' ? 'إلى مستودع' : 'من مستودع'}><select className="input" value={b.warehouse_id} onChange={(e) => set('warehouse_id', e.target.value)}>{ops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
        {kind === 'transfer' && <Field label="إلى مستودع"><select className="input" value={b.to_warehouse_id || ''} onChange={(e) => set('to_warehouse_id', e.target.value)}><option value="">اختر</option>{warehouses.filter((w) => w.id !== b.warehouse_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>}
        {item.tracking === 'serial' && kind !== 'count' ? (kind === 'receive' ? <Field label="الرقم التسلسلي للوحدة"><input className="input" value={b.serial || ''} onChange={(e) => set('serial', e.target.value)} /></Field>
          : <><Field label="الوحدة"><select className="input" value={b.serial_id || ''} onChange={(e) => set('serial_id', e.target.value)}><option value="">اختر أو امسح</option>{serials.filter((s) => (kind === 'return' ? ['issued', 'installed'].includes(s.status) : s.status === 'in_stock')).map((s) => <option key={s.id} value={s.id}>{s.serial}</option>)}</select></Field><QrScanner compact label="مسح QR الوحدة" onCode={(c) => set('serial_id', c)} /></>)
          : <Field label={kind === 'count' ? 'الكمية المعدودة فعليًا' : `الكمية (${item.unit})`}><input className="input num" type="number" name="qty" value={b.qty} onChange={(e) => set('qty', e.target.value)} /></Field>}
        {kind === 'receive' && <Field label="تكلفة الوحدة (ر.س) — اختياري"><input className="input" type="number" value={b.unit_cost || ''} onChange={(e) => set('unit_cost', e.target.value)} /></Field>}
        {kind === 'issue' && <><div className="seg"><button type="button" className={b.link === 'wo' ? 'on' : ''} onClick={() => set('link', 'wo')}>أمر ورشة</button><button type="button" className={b.link === 'target' ? 'on' : ''} onClick={() => set('link', 'target')}>مركبة / معدة</button></div>
          {b.link === 'wo' ? <Field label="أمر الورشة"><select className="input" value={b.work_order_id || ''} onChange={(e) => set('work_order_id', e.target.value)}><option value="">اختر</option>{lk?.work_orders.map((w) => <option key={w.id} value={w.id}>{w.no} — {w.target_label}</option>)}</select></Field>
            : <Field label="الأصل"><select className="input" value={b.target || ''} onChange={(e) => set('target', e.target.value)}><option value="">اختر</option>{lk?.targets.map((t) => <option key={t.id} value={`${t.type}:${t.id}`}>{t.label} — {t.name || ''}</option>)}</select></Field>}
          <Field label="المستلم"><input className="input" value={b.received_by || ''} onChange={(e) => set('received_by', e.target.value)} /></Field></>}
        <Field label="ملاحظة"><input className="input" value={b.note || ''} onChange={(e) => set('note', e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
const MovesTable = ({ rows }) => (!rows.length ? <Empty>لا توجد حركات</Empty> : <div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>الوقت</th><th>النوع</th><th>الصنف</th><th>الكمية</th><th>المستودع</th><th>الرصيد</th><th>الأصل / أمر الورشة</th><th>الطلب</th><th>التكلفة</th><th>المنفذ</th></tr></thead>
  <tbody>{rows.map((m) => <tr key={m.id} data-move={m.no}><td className="num">{m.no}</td><td className="num small">{dt(m.at)}</td><td><Chip>{m.kind_ar}</Chip></td><td>{m.item_name}{m.serial && <div className="tiny num">S/N {m.serial}</div>}</td><td className="num">{n(m.qty)}</td><td className="small">{m.from_warehouse || ''}{m.to_warehouse ? ` ← ${m.to_warehouse}` : ''}</td><td className="num small">{n(m.before_qty)} ← <b>{n(m.after_qty)}</b></td><td className="small">{m.target_label || '—'}{m.work_order_no && <div className="tiny">{m.work_order_no}</div>}</td><td className="num small">{m.request_no ? <L to={`/cx/requests/${m.request_id}`}>{m.request_no}</L> : '—'}</td><td className="num small">{sar(m.total_cost_halalas / 100)}</td><td className="small">{m.by_name}</td></tr>)}</tbody></table></div>);
function Moves() { const [f, setF] = useState({}); const r = useApi('/cx/moves?' + qs(f), [qs(f)]);
  return <><div className="card filters row"><select className="input" value={f.kind || ''} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="">كل الحركات</option>{[['receive', 'استلام'], ['issue', 'صرف'], ['transfer', 'تحويل'], ['return', 'مرتجع'], ['count', 'جرد']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><div className="grow" /><a className="btn outline-good" href={`/api/cx/reports/stock?${qs({ ...f, format: 'xlsx' })}&token=${auth.token}`}><FileSpreadsheet size={15} /> Excel</a></div>{r.loading ? <Spinner /> : <div className="card"><MovesTable rows={r.data} /></div>}</>; }
function WorkOrders() {
  const me = useMe(); const r = useApi('/cx/work-orders'); const lk = useApi('/cx/lookups'); const [open, setOpen] = useState(false); const [b, setB] = useState({}); const [sel, setSel] = useState(null);
  const save = async () => { const [t, id] = (b.target || '').split(':'); try { await api('/cx/work-orders', { method: 'POST', body: { target_type: t, target_id: id, title: b.title } }); setOpen(false); r.reload(); } catch (e) { fail(e); } };
  return <>
    {cxHas(me, 'workshop', 'store') && <div className="row mb"><button className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> أمر ورشة</button></div>}
    {r.loading ? <Spinner /> : !r.data.length ? <Empty>لا توجد أوامر</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>الأصل</th><th>الوصف</th><th>الحالة</th><th>تكلفة القطع</th><th>فُتح</th></tr></thead><tbody>{r.data.map((w) => <tr key={w.id} className="click" data-wo={w.no} onClick={() => setSel(w.id)}><td className="num"><b>{w.no}</b></td><td>{w.target_label}</td><td>{w.title}</td><td><Chip tone={w.status === 'open' ? 'warn' : 'good'}>{w.status === 'open' ? 'مفتوح' : 'مغلق'}</Chip></td><td className="num">{sar(w.parts_cost_halalas / 100)}</td><td className="small">{w.opened_by_name} · {dOnly(w.opened_at)}</td></tr>)}</tbody></table></div></div>}
    {open && <Modal title="أمر ورشة جديد" onClose={() => setOpen(false)} footer={<button className="btn primary" onClick={save}>حفظ</button>}><div className="stack"><Field label="المركبة / المعدة"><select className="input" onChange={(e) => setB({ ...b, target: e.target.value })}><option value="">اختر</option>{lk.data?.targets.map((t) => <option key={t.id} value={`${t.type}:${t.id}`}>{t.label} — {t.name || ''}</option>)}</select></Field><Field label="الوصف"><input className="input" onChange={(e) => setB({ ...b, title: e.target.value })} /></Field></div></Modal>}
    {sel && <WorkOrderModal id={sel} onClose={() => { setSel(null); r.reload(); }} />}
  </>;
}
function WorkOrderModal({ id, onClose }) {
  const r = useApi(`/cx/work-orders/${id}`, [id]);
  if (!r.data) return null; const w = r.data;
  return <Modal title={`${w.no} — ${w.target_label}`} onClose={onClose} wide><div className="stack"><div>{w.title} · <Chip tone={w.status === 'open' ? 'warn' : 'good'}>{w.status === 'open' ? 'مفتوح' : 'مغلق'}</Chip> · تكلفة القطع <b>{sar(w.parts_cost_halalas / 100)}</b></div>
    <h4 style={{ margin: 0 }}>القطع المصروفة</h4><MovesTable rows={w.parts} />{w.requests.length > 0 && <div className="small">الطلبات: {w.requests.map((x) => <L key={x.id} to={`/cx/requests/${x.id}`}>{x.no} ({x.status_ar}) </L>)}</div>}
    {w.status === 'open' && <button className="btn outline" onClick={async () => { try { await api(`/cx/work-orders/${id}/close`, { method: 'POST' }); toast('أُغلق أمر الورشة'); r.reload(); } catch (e) { fail(e); } }}>إغلاق الأمر</button>}</div></Modal>;
}

/* ================= الطلبات ================= */
export function CxNewRequest() {
  const lk = useApi('/cx/lookups'); const q0 = query();
  const [type, setType] = useState(q0.type || ''); const [b, setB] = useState({ asset_id: q0.asset_id || '', contract_id: q0.contract_id || '', lines: [] }); const [files, setFiles] = useState([]); const [busy, setBusy] = useState(false);
  const set = (k, v) => setB({ ...b, [k]: v });
  useEffect(() => { if (type === 'contract_renew' && b.contract_id && lk.data) { const c = lk.data.contracts.find((x) => x.id === b.contract_id); if (c && !b.start_date) { const s = new Date(Date.parse(c.end_date) + 864e5); const e = new Date(s.getTime() + 365 * 864e5); setB((x) => ({ ...x, start_date: s.toISOString().slice(0, 10), end_date: e.toISOString().slice(0, 10), duration_months: 12 })); } } }, [type, b.contract_id, lk.data]);
  if (lk.loading) return <Spinner />; const d = lk.data;
  const T = d.types.find((t) => t.key === type);
  const ICON = { custody: Laptop, stock: Package, purchase: ClipboardList, repair: Wrench, contract: FileSignature };
  const send = async () => {
    setBusy(true);
    try { const [tt, ti] = (b.target || '').split(':'); const r = await api('/cx/requests', { method: 'POST', body: { ...b, type, target_type: tt || undefined, target_id: ti || undefined, files } }); toast(`أُرسل الطلب ${r.no}${r.next ? ` — عند: ${r.next.who}` : ''}`); navigate(`/cx/requests/${r.id}`); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const lineEditor = (withItems, withCost) => (
    <Field label="الأصناف">
      <div className="stack">{b.lines.map((l, i) => <div key={i} className="row cx-line-edit">
        {withItems ? <select className="input grow" data-line-item value={l.item_id || ''} onChange={(e) => { const ls = [...b.lines]; ls[i] = { ...l, item_id: e.target.value }; set('lines', ls); }}><option value="">اختر الصنف</option>{d.items.map((it) => <option key={it.id} value={it.id}>{it.code} — {it.name}</option>)}</select>
          : <input className="input grow" placeholder="الصنف المطلوب" value={l.description || ''} onChange={(e) => { const ls = [...b.lines]; ls[i] = { ...l, description: e.target.value }; set('lines', ls); }} />}
        <input className="input num" style={{ width: 90 }} type="number" data-line-qty placeholder="الكمية" value={l.qty || ''} onChange={(e) => { const ls = [...b.lines]; ls[i] = { ...l, qty: e.target.value }; set('lines', ls); }} />
        {withCost && <input className="input num" style={{ width: 120 }} type="number" placeholder="سعر الوحدة" value={l.unit_cost || ''} onChange={(e) => { const ls = [...b.lines]; ls[i] = { ...l, unit_cost: e.target.value }; set('lines', ls); }} />}
        <button className="btn sm" onClick={() => set('lines', b.lines.filter((_, j) => j !== i))}><X size={14} /></button></div>)}
        <button type="button" className="btn sm outline" data-add-line onClick={() => set('lines', [...b.lines, { qty: 1 }])}><Plus size={14} /> إضافة صنف</button></div>
    </Field>);
  return (
    <>
      <Title sub="اختر نوع الطلب وحدد الفرع أو المشروع، واربطه بالأصل أو أمر الورشة عند الحاجة">طلب جديد</Title>
      {!type ? <div className="cx-types">{d.types.map((t) => { const I = ICON[t.group]; return <button key={t.key} className="card" data-type={t.key} onClick={() => setType(t.key)}><I size={22} /><b>{t.label}</b></button>; })}</div> : <div className="card stack cx-form">
        <div className="row"><b>{T.label}</b><div className="grow" /><button className="btn sm" onClick={() => setType('')}>تغيير النوع</button></div>
        <div className="grid g2">
          <Field label="المشروع"><select className="input" data-f="project" value={b.project_id || ''} onChange={(e) => set('project_id', e.target.value)}><option value="">—</option>{d.projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select></Field>
          {!b.project_id && <Field label="أو الفرع"><select className="input" data-f="branch" value={b.branch_id || ''} onChange={(e) => set('branch_id', e.target.value)}><option value="">—</option>{d.branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
        </div>
        {type === 'custody_new' && <div className="grid g2"><Field label="نوع العهدة"><select className="input" data-f="asset_type" value={b.asset_type || ''} onChange={(e) => set('asset_type', e.target.value)}><option value="">اختر</option>{Object.entries(d.asset_types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field><Field label="المواصفات"><input className="input" value={b.spec || ''} onChange={(e) => set('spec', e.target.value)} /></Field></div>}
        {['custody_replace', 'custody_return', 'custody_transfer'].includes(type) && <Field label="العهدة"><select className="input" value={b.asset_id} onChange={(e) => set('asset_id', e.target.value)}><option value="">اختر من عُهدك</option>{d.my_assets.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></Field>}
        {type === 'custody_transfer' && <Field label="إلى الموظف (أو اترك فارغًا للنقل للمشروع المحدد)"><select className="input" value={b.to_membership_id || ''} onChange={(e) => set('to_membership_id', e.target.value)}><option value="">—</option>{d.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>}
        {(type === 'parts_issue' || type === 'stock_transfer') && <div className="grid g2"><Field label="المستودع"><select className="input" data-f="warehouse" value={b.warehouse_id || ''} onChange={(e) => set('warehouse_id', e.target.value)}><option value="">اختر</option>{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
          {type === 'stock_transfer' ? <Field label="إلى مستودع"><select className="input" value={b.to_warehouse_id || ''} onChange={(e) => set('to_warehouse_id', e.target.value)}><option value="">اختر</option>{d.warehouses.filter((w) => w.id !== b.warehouse_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
            : <Field label="أمر الورشة"><select className="input" data-f="work_order" value={b.work_order_id || ''} onChange={(e) => set('work_order_id', e.target.value)}><option value="">— أو اختر المركبة أدناه</option>{d.work_orders.map((w) => <option key={w.id} value={w.id}>{w.no} — {w.target_label}</option>)}</select></Field>}
          {type === 'parts_issue' && !b.work_order_id && <Field label="المركبة / المعدة"><select className="input" value={b.target || ''} onChange={(e) => set('target', e.target.value)}><option value="">اختر</option>{d.targets.map((t) => <option key={t.id} value={`${t.type}:${t.id}`}>{t.label} — {t.name || ''}</option>)}</select></Field>}</div>}
        {(type === 'parts_issue' || type === 'stock_transfer') && lineEditor(true, false)}
        {type === 'purchase' && <>{lineEditor(false, true)}<Field label="المورد المقترح"><input className="input" value={b.supplier || ''} onChange={(e) => set('supplier', e.target.value)} /></Field></>}
        {type === 'repair' && <Field label="الأصل"><select className="input" value={b.asset_id ? 'cx:' + b.asset_id : b.target || ''} onChange={(e) => { const v = e.target.value; v.startsWith('cx:') ? setB({ ...b, asset_id: v.slice(3), target: '' }) : setB({ ...b, asset_id: '', target: v }); }}><option value="">اختر</option><optgroup label="عُهدي">{d.my_assets.map((a) => <option key={a.id} value={'cx:' + a.id}>{a.code} — {a.name}</option>)}</optgroup><optgroup label="المعدات والمركبات">{d.targets.map((t) => <option key={t.id} value={`${t.type}:${t.id}`}>{t.label} — {t.name || ''}</option>)}</optgroup></select></Field>}
        {['custody_new', 'repair'].includes(type) && <Field label="القيمة التقديرية (ر.س) — لتحديد مسار الاعتماد"><input className="input" type="number" value={b.estimated_value || ''} onChange={(e) => set('estimated_value', e.target.value)} /></Field>}
        {T.group === 'contract' && <>
          {type !== 'contract_new' && <Field label="العقد"><select className="input" data-f="contract" value={b.contract_id} onChange={(e) => set('contract_id', e.target.value)}><option value="">اختر</option>{d.contracts.map((c) => <option key={c.id} value={c.id}>{c.no} — {c.title} (ينتهي {c.end_date})</option>)}</select></Field>}
          <div className="grid g2">
            {type === 'contract_new' && <><Field label="عنوان العقد"><input className="input" value={b.contract_title || ''} onChange={(e) => set('contract_title', e.target.value)} /></Field><Field label="اسم المورد / الطرف الآخر"><input className="input" value={b.supplier || ''} onChange={(e) => set('supplier', e.target.value)} /></Field><Field label="بريد الطرف الآخر"><input className="input" value={b.supplier_email || ''} onChange={(e) => set('supplier_email', e.target.value)} /></Field></>}
            <Field label="قيمة العقد (ر.س)"><input className="input num" type="number" data-f="value" value={b.value || ''} onChange={(e) => set('value', e.target.value)} /></Field>
            <Field label="المدة (شهر)"><input className="input num" type="number" value={b.duration_months || ''} onChange={(e) => set('duration_months', e.target.value)} /></Field>
            <Field label="تاريخ البداية"><input className="input" type="date" value={b.start_date || ''} onChange={(e) => set('start_date', e.target.value)} /></Field>
            <Field label="تاريخ النهاية"><input className="input" type="date" value={b.end_date || ''} onChange={(e) => set('end_date', e.target.value)} /></Field>
          </div>
          {(type === 'contract_new' || type === 'contract_amend') && <Field label="نطاق العمل"><textarea className="input" rows={3} value={b.scope || ''} onChange={(e) => set('scope', e.target.value)} /></Field>}
        </>}
        <Field label="السبب *"><textarea className="input" rows={2} data-f="reason" value={b.reason || ''} onChange={(e) => set('reason', e.target.value)} /></Field>
        <Uploader kinds={T.group === 'contract' ? ['contract_version', 'attachment'] : ['photo', 'attachment', 'quote']} value={files} onChange={setFiles} />
        <button className="btn primary" disabled={busy} data-send-request onClick={send}>{busy ? 'جارٍ الإرسال…' : 'إرسال الطلب'}</button>
      </div>}
    </>
  );
}
function RequestList({ box }) {
  const path = usePath(); const f0 = query(); const [f, setF] = useState({ box, ...f0 }); useEffect(() => setF({ box, ...query() }), [path, box]);
  const r = useApi('/cx/requests?' + qs(f), [qs(f)]);
  return r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : !r.data.length ? <Empty>لا توجد طلبات</Empty> :
    <div className="stack">{r.data.map((x) => <button key={x.id} className="card cx-req" data-req={x.no} onClick={() => navigate(`/cx/requests/${x.id}`)}>
      <div className="row"><b className="num">{x.no}</b><span className="tiny muted">{x.type_ar}</span><div className="grow" /><Chip tone={RQ_TONE[x.status]}>{x.status_ar}</Chip>{x.overdue && <Chip tone="bad">متأخر</Chip>}</div>
      <div className="small">{x.title}</div>
      <div className="tiny muted">{x.requester_name} · {dt(x.created_at)}{x.amount_sar > 0 && ` · ${sar(x.amount_sar)}`}{x.project_code && ` · ${x.project_code}`}{x.branch_name && ` · ${x.branch_name}`}</div>
      {x.next && <div className="tiny cx-next"><Clock size={12} /> الإجراء التالي: <b>{x.next.what}</b> — {x.next.who}</div>}
    </button>)}</div>;
}
export function CxRequests() {
  const me = useMe(); const box = query().box || 'mine';
  return (
    <>
      <Title sub="رقم الطلب وحالته ومن عنده الإجراء التالي">{box === 'mine' ? 'طلباتي' : box === 'fulfil' ? 'طلبات للتنفيذ' : 'الطلبات'}</Title>
      <div className="row mb"><button className="btn primary" data-new onClick={go('/cx/requests/new')}><Plus size={16} /> طلب جديد</button><div className="grow" />
        <div className="tabs" style={{ margin: 0 }}>{[['mine', 'طلباتي'], ...(cxHas(me, 'store', 'purchase', 'workshop', 'assets') ? [['fulfil', 'للتنفيذ']] : []), ...(cxHas(me, 'reports') ? [['all', 'كل الطلبات']] : [])].map(([k, l]) => <button key={k} className={box === k ? 'on' : ''} onClick={() => navigate('/cx/requests?box=' + k)}>{l}</button>)}</div></div>
      <RequestList box={box} />
    </>
  );
}
export function CxApprovals() {
  const [tab, setTab] = useState('inbox'); const me = useMe();
  return (
    <>
      <Title sub="افتح الطلب والمرفقات واختر: موافقة، رفض مع السبب، أو إرجاع للاستكمال">الموافقات</Title>
      <div className="tabs">{[['inbox', 'بانتظار موافقتي'], ['decided', 'قراراتي السابقة'], ['delegation', 'التفويض أثناء الإجازة']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'delegation' ? <Delegations /> : <RequestList box={tab} />}
    </>
  );
}
function Delegations() {
  const me = useMe(); const r = useApi('/cx/delegations'); const lk = useApi('/cx/lookups'); const [b, setB] = useState({});
  const add = async () => { try { await api('/cx/delegations', { method: 'POST', body: b }); toast('فُعّل التفويض'); r.reload(); } catch (e) { fail(e); } };
  return <Card title="تفويض موافقاتي مؤقتًا" icon={ic(User)}>
    <div className="row"><select className="input" onChange={(e) => setB({ ...b, to_membership_id: e.target.value })}><option value="">المفوَّض</option>{lk.data?.members.filter((m) => m.id !== me.current_membership).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      <input className="input" type="date" onChange={(e) => setB({ ...b, starts_on: e.target.value })} /><input className="input" type="date" onChange={(e) => setB({ ...b, ends_on: e.target.value })} /><input className="input" placeholder="السبب (إجازة…)" onChange={(e) => setB({ ...b, reason: e.target.value })} /><button className="btn primary" onClick={add}>تفويض</button></div>
    <div className="stack mt">{(r.data || []).map((d) => <div key={d.id} className="row cx-line"><span>{d.from_name} ← <b>{d.to_name}</b></span><span className="tiny muted">{d.starts_on} – {d.ends_on} {d.reason}</span><div className="grow" />{d.current && <Chip tone="good">ساري</Chip>}{d.active ? <button className="btn sm" onClick={async () => { await api(`/cx/delegations/${d.id}/end`, { method: 'POST' }); r.reload(); }}>إنهاء</button> : <Chip>منتهٍ</Chip>}</div>)}</div>
  </Card>;
}
export function CxRequest({ id }) {
  const me = useMe(); const r = useApi(`/cx/requests/${id}`, [id]); const [modal, setModal] = useState(null);
  if (r.loading && !r.data) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const d = r.data, x = d.request; const done = (m) => { if (m) toast(m); setModal(null); r.reload(); };
  const decide = async (decision) => {
    const comment = decision === 'approve' ? (prompt('تعليق (اختياري)') ?? null) : prompt(decision === 'reject' ? 'سبب الرفض' : decision === 'return' ? 'المطلوب استكماله' : 'التعليق');
    if (comment === null || (decision !== 'approve' && !comment)) return;
    try { const res = await api(`/cx/requests/${id}/decide`, { method: 'POST', body: { decision, comment, version_id: d.latest_version?.id } }); done(res.next ? `تم — التالي: ${res.next.what} (${res.next.who})` : 'تم'); } catch (e) { fail(e); }
  };
  return (
    <>
      <Title sub={`${x.type_ar} · ${x.requester_name} · ${dt(x.created_at)}`}><span className="num">{x.no}</span></Title>
      <div className="card ops-head" data-status={x.status}>
        <div className="grow">
          <div className="row"><Chip tone={RQ_TONE[x.status]}>{x.status_ar}</Chip>{x.overdue && <Chip tone="bad">متأخر عند المعتمد</Chip>}{x.revision > 1 && <Chip tone="info">مراجعة رقم {x.revision}</Chip>}</div>
          <h3 style={{ margin: '10px 0 4px' }}>{x.title}</h3>
          <div className="small">{x.reason}</div>
          <dl className="tk-dl mt">{x.branch_name && <><dt>الفرع</dt><dd>{x.branch_name}</dd></>}{x.project_code && <><dt>المشروع</dt><dd>{x.project_code}</dd></>}{x.amount_sar > 0 && <><dt>القيمة</dt><dd>{sar(x.amount_sar)}</dd></>}{x.supplier && <><dt>المورد</dt><dd>{x.supplier}</dd></>}
            {d.warehouse && <><dt>المستودع</dt><dd>{d.warehouse.name}{d.to_warehouse && ` ← ${d.to_warehouse.name}`}</dd></>}{d.work_order && <><dt>أمر الورشة</dt><dd>{d.work_order.no} — {d.work_order.title}</dd></>}{d.target_label && <><dt>الأصل</dt><dd>{d.target_label}</dd></>}{d.asset && <><dt>العهدة</dt><dd><L to={`/cx/assets/${d.asset.id}`}>{d.asset.code} — {d.asset.name}</L></dd></>}{d.to_name && <><dt>إلى</dt><dd>{d.to_name}</dd></>}
            {x.data.po_number && <><dt>أمر الشراء</dt><dd>{x.data.po_number}</dd></>}{x.group === 'contract' && <><dt>الطرف الآخر</dt><dd>{x.data.supplier}</dd><dt>المدة</dt><dd>{x.data.start_date} ← {x.data.end_date}</dd>{x.data.parent_no && <><dt>يجدد العقد</dt><dd>{x.data.parent_no}</dd></>}</>}</dl>
          {x.next && <div className="cx-next mt"><Clock size={14} /> الإجراء التالي: <b>{x.next.what}</b> — {x.next.who}</div>}
          <Files files={d.files} />
        </div>
        <div className="stack" style={{ minWidth: 210 }}>
          {d.can.decide && <><button className="btn outline-good" data-decide="approve" onClick={() => decide('approve')}><CheckCircle2 size={15} /> موافقة</button><button className="btn" data-decide="return" onClick={() => decide('return')}><Undo2 size={15} /> إرجاع للاستكمال</button><button className="btn" data-decide="reject" onClick={() => decide('reject')}><XCircle size={15} /> رفض</button><button className="btn sm" onClick={() => decide('comment')}><MessageSquare size={14} /> تعليق</button></>}
          {d.can.fulfil && <FulfilButtons d={d} onAct={setModal} />}
          {d.can.add_version && <button className="btn outline" onClick={() => setModal({ t: 'version' })}><Upload size={15} /> نسخة جديدة من العقد</button>}
          {d.can.edit && <button className="btn outline" onClick={() => setModal({ t: 'edit' })}>{x.status === 'returned' ? 'استكمال وإعادة الإرسال' : 'تعديل'}</button>}
          {d.can.cancel && <button className="btn sm" onClick={async () => { const reason = prompt('سبب الإلغاء'); if (!reason) return; try { await api(`/cx/requests/${id}/cancel`, { method: 'POST', body: { reason } }); done('أُلغي'); } catch (e) { fail(e); } }}>إلغاء الطلب</button>}
          {d.contract && <L to={`/cx/contracts/${d.contract.id}`}><FileSignature size={14} /> العقد {d.contract.no} — {d.contract.status_ar}</L>}
        </div>
      </div>
      <Card title="مسار الاعتماد" icon={ic(ShieldCheck)}><Steps steps={d.steps} status={x.status} /></Card>
      {d.lines.length > 0 && <Card title="الأصناف" icon={ic(Package)}><div className="tscroll"><table className="t"><thead><tr><th>الصنف</th><th>المطلوب</th><th>المنفّذ</th><th>المتبقي</th>{d.warehouse && <th>المتاح بالمستودع</th>}<th>سعر الوحدة</th></tr></thead><tbody>{d.lines.map((l) => <tr key={l.id} data-line={l.item_code || l.description}><td>{l.item_code && <span className="num tiny muted">{l.item_code} </span>}{l.description}</td><td className="num">{n(l.qty)}</td><td className="num"><b>{n(l.qty_done)}</b></td><td className="num">{n(l.qty - l.qty_done)}</td>{d.warehouse && <td className="num">{l.available != null ? n(l.available) : '—'}</td>}<td className="num small">{sar(l.unit_cost_halalas / 100)}</td></tr>)}</tbody></table></div></Card>}
      {d.versions.length > 0 && <Card title="نسخ العقد" icon={ic(FileSignature)}>{d.versions.map((v) => <div key={v.id} className="row cx-line"><b>النسخة {v.version}</b><a href={fileUrl(v.file_id)} target="_blank" rel="noreferrer">فتح الملف</a><span className="tiny muted">{v.by_name} · {dt(v.created_at)} · {v.note || ''}</span><span className="tiny num muted">SHA-256 {v.sha256.slice(0, 12)}…</span></div>)}</Card>}
      {(d.asset_moves.length > 0 || d.stock_moves.length > 0) && <Card title="التنفيذ" icon={ic(Package)}>{d.asset_moves.map((m) => <div key={m.id} className="row cx-line"><b className="num">{m.no}</b><span>{m.kind_ar} — {m.code} {m.name}</span>{m.confirm_status && <Chip tone={{ pending: 'warn', confirmed: 'good', disputed: 'bad' }[m.confirm_status]}>{{ pending: 'بانتظار تأكيد الموظف', confirmed: 'أكد الاستلام', disputed: 'اختلاف' }[m.confirm_status]}</Chip>}<a target="_blank" rel="noreferrer" href={`/api/cx/asset-moves/${m.id}/print?token=${auth.token}`}>محضر PDF</a></div>)}{d.stock_moves.length > 0 && <MovesTable rows={d.stock_moves} />}</Card>}
      <Card title="سجل الطلب" icon={ic(History)}><ul className="ops-trail">{d.events.map((e) => <li key={e.id}><span className="num tiny muted">{dt(e.at)}</span> <b>{EV[e.action] || e.action}</b> — {e.user_name || 'النظام'}{e.data.decision && ` · ${({ approve: 'موافقة', reject: 'رفض', return: 'إرجاع', comment: 'تعليق' })[e.data.decision]} (${e.data.step})`}{e.data.on_behalf && ` نيابة عن ${e.data.on_behalf}`}{e.data.version && ` · النسخة ${e.data.version}`}{e.data.comment && ` — «${e.data.comment}»`}{e.data.reason && ` — ${e.data.reason}`}{e.data.moves && ` · ${e.data.moves.join('، ')}`}{e.data.recipient && ` · ${e.data.recipient}`}</li>)}</ul></Card>
      {modal?.t === 'lines' && <FulfilLines d={d} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'asset' && <FulfilAsset d={d} act={modal.act} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'purchase' && <FulfilPurchase d={d} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'version' && <VersionModal id={id} onClose={() => setModal(null)} onDone={done} />}
      {modal?.t === 'edit' && <EditRequest d={d} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}
const EV = { submitted: 'رُفع الطلب', decision: 'قرار', restarted: 'أُعيد الاعتماد من البداية', resubmitted: 'أُعيد الإرسال بعد الاستكمال', rereview: 'أُعيد للمراجعة بعد تعديل المبلغ/الكمية/المورد', edited: 'عُدّل', version: 'نسخة عقد جديدة', fulfilled: 'صرف / تنفيذ', delivered: 'تم التسليم', completed: 'اكتمل', cancelled: 'أُلغي', contract_created: 'أُنشئ العقد (معتمد داخليًا)', sent: 'أُرسل للطرف الآخر', opened: 'فتحه الطرف الآخر', signed: 'وقّعه الطرف الآخر' };
function FulfilButtons({ d, onAct }) {
  const t = d.request.type;
  if (t === 'parts_issue' || t === 'stock_transfer') return <button className="btn primary" data-fulfil="lines" onClick={() => onAct({ t: 'lines' })}><Package size={15} /> {t === 'parts_issue' ? 'صرف بمسح QR' : 'تنفيذ التحويل'}</button>;
  if (t === 'custody_new' || t === 'custody_replace') return <button className="btn primary" data-fulfil="issue" onClick={() => onAct({ t: 'asset', act: 'issue' })}><QrCode size={15} /> تسليم العهدة بمسح QR</button>;
  if (t === 'custody_return') return <button className="btn primary" data-fulfil="return" onClick={() => onAct({ t: 'asset', act: 'return' })}><Undo2 size={15} /> استلام المرتجع</button>;
  if (t === 'custody_transfer') return <button className="btn primary" onClick={() => onAct({ t: 'asset', act: 'transfer' })}><ArrowLeftRight size={15} /> تنفيذ النقل</button>;
  if (t === 'purchase') return <button className="btn primary" onClick={() => onAct({ t: 'purchase' })}>تسجيل الشراء</button>;
  if (t === 'repair') return <button className="btn primary" onClick={async () => { try { await api(`/cx/requests/${d.request.id}/fulfil`, { method: 'POST', body: {} }); onAct(null); location.reload(); } catch (e) { fail(e); } }}><Wrench size={15} /> فتح أمر إصلاح</button>;
  return null;
}
function FulfilAsset({ d, act, onClose, onDone }) {
  const [asset, setAsset] = useState(act !== 'issue' ? d.asset : null); const [err, setErr] = useState(null);
  const pick = async (code) => { setErr(null); try { const s = await api('/cx/scan/' + encodeURIComponent(code)).catch(() => null); const det = await api('/cx/assets/' + encodeURIComponent(s?.id || code)); if (det.asset.status !== 'available') throw new Error(`${det.asset.code} حالته «${det.asset.status_ar}»`); setAsset(det.asset); } catch (e) { setErr(e.message); } };
  if (!asset) return <Modal title="تسليم العهدة — امسح QR الأصل" onClose={onClose}><div className="stack"><Alert tone="info">المطلوب: <b>{d.request.title}</b> لـ {d.request.requester_name}</Alert><QrScanner label="مسح QR الأصل" onCode={pick} />{err && <Alert tone="bad">{err}</Alert>}</div></Modal>;
  return <AssetActionModal act={act} d={{ asset }} request={{ id: d.request.id, requester_membership_id: d.request.requester_membership_id }} onClose={onClose} onDone={onDone} />;
}
function FulfilLines({ d, onClose, onDone }) {
  const [q, setQ] = useState(() => Object.fromEntries(d.lines.map((l) => [l.id, l.qty - l.qty_done]))); const [ser, setSer] = useState({}); const [scanned, setScanned] = useState({}); const [recv, setRecv] = useState(d.request.requester_name); const key = useMemo(() => opId(), []); const [busy, setBusy] = useState(false);
  const onCode = async (code) => {
    try { const s = await api('/cx/scan/' + encodeURIComponent(code));
      if (s.kind === 'item') { const l = d.lines.find((x) => x.item_id === s.id); if (!l) return toast('الصنف الممسوح ليس في هذا الطلب', 'bad'); setScanned({ ...scanned, [l.id]: true }); toast(`تم التعرف على ${l.description}`); }
      else if (s.kind === 'serial') { const l = d.lines.find((x) => x.item_id === s.item_id); if (!l) return toast('الوحدة ليست من أصناف الطلب', 'bad'); setSer({ ...ser, [l.id]: [...new Set([...(ser[l.id] || []), s.id])] }); setScanned({ ...scanned, [l.id]: true }); }
      else toast('امسح ملصق الصنف أو الوحدة', 'bad');
    } catch (e) { fail(e); }
  };
  const save = async () => { setBusy(true); try { const r = await api(`/cx/requests/${d.request.id}/fulfil-lines`, { method: 'POST', body: { op_key: key, received_by: recv, lines: d.lines.map((l) => ({ line_id: l.id, qty: Number(q[l.id]) || 0, serial_ids: ser[l.id] })).filter((x) => x.qty > 0 || x.serial_ids?.length) } }); onDone(r.status === 'completed' ? 'صُرف الطلب بالكامل' : `صُرف جزئيًا — المتبقي ${n(r.remaining)}`); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <Modal title={`صرف ${d.request.no} من ${d.warehouse?.name}`} onClose={onClose} footer={<button className="btn primary" disabled={busy} data-fulfil-save onClick={save}>تأكيد الصرف</button>}>
      <div className="stack">
        <QrScanner label="مسح QR الصنف / الوحدة" onCode={onCode} />
        {d.lines.map((l) => <div key={l.id} className={'cx-fl ' + (scanned[l.id] ? 'ok' : '')} data-fl={l.item_code}>
          <div className="row"><b>{l.description}</b>{scanned[l.id] && <Chip tone="good">مُمسوح</Chip>}<div className="grow" /><span className="tiny muted">المتبقي {n(l.qty - l.qty_done)} · المتاح {n(l.available)}</span></div>
          {l.tracking === 'serial' ? <div className="small">الوحدات: {(ser[l.id] || []).map((s) => l.serials.find((x) => x.id === s)?.serial).join('، ') || 'امسح QR كل وحدة'}</div>
            : <Field label={`الكمية المصروفة الآن (${l.unit})`}><input className="input num" type="number" min="0" data-fl-qty={l.item_code} value={q[l.id]} onChange={(e) => setQ({ ...q, [l.id]: e.target.value })} /></Field>}
        </div>)}
        <Field label="المستلم"><input className="input" value={recv} onChange={(e) => setRecv(e.target.value)} /></Field>
        <div className="tiny muted">يمكن الصرف الجزئي؛ تبقى الكمية المتبقية في الطلب، ولا تُصرف الكمية نفسها مرتين.</div>
      </div>
    </Modal>
  );
}
function FulfilPurchase({ d, onClose, onDone }) {
  const [b, setB] = useState({ amount: d.request.amount_sar, supplier: d.request.supplier || '' });
  const save = async () => { try { const r = await api(`/cx/requests/${d.request.id}/fulfil`, { method: 'POST', body: b }); onDone(r.rereview ? 'تغيّر المبلغ/المورد — أُعيد الطلب للمراجعة حسب سياسة الشركة' : 'سُجّل الشراء'); } catch (e) { fail(e); } };
  return <Modal title="تسجيل الشراء" onClose={onClose} footer={<button className="btn primary" onClick={save}>حفظ</button>}><div className="stack"><Field label="رقم أمر الشراء"><input className="input" onChange={(e) => setB({ ...b, po_number: e.target.value })} /></Field><Field label="المبلغ الفعلي (ر.س)"><input className="input" type="number" value={b.amount} onChange={(e) => setB({ ...b, amount: e.target.value })} /></Field><Field label="المورد"><input className="input" value={b.supplier} onChange={(e) => setB({ ...b, supplier: e.target.value })} /></Field></div></Modal>;
}
function VersionModal({ id, onClose, onDone }) {
  const [files, setFiles] = useState([]); const [note, setNote] = useState('');
  const save = async () => { if (!files[0]) return toast('أرفق الملف', 'bad'); try { const r = await api(`/cx/requests/${id}/versions`, { method: 'POST', body: { file_id: files[0].file_id, note } }); onDone(`أُضيفت النسخة ${r.version} — يُعاد الاعتماد من البداية`); } catch (e) { fail(e); } };
  return <Modal title="نسخة جديدة من العقد" onClose={onClose} footer={<button className="btn primary" onClick={save}>رفع</button>}><div className="stack"><Uploader kinds={['contract_version']} value={files} onChange={setFiles} /><Field label="ما الذي تغيّر؟"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field><Alert tone="info">بعد رفع نسخة جديدة يُعاد مسار الاعتماد ليعتمد كل شخص النسخة التي راجعها.</Alert></div></Modal>;
}
function EditRequest({ d, onClose, onDone }) {
  const x = d.request; const [b, setB] = useState({ reason: x.reason, supplier: x.supplier || '', lines: d.lines.map((l) => ({ item_id: l.item_id, description: l.description, qty: l.qty, unit_cost: l.unit_cost_halalas / 100 })), value: x.group === 'contract' ? x.amount_sar : undefined }); const [files, setFiles] = useState([]);
  const save = async () => { try { const r = await api(`/cx/requests/${x.id}`, { method: 'PUT', body: { ...b, files, lines: d.lines.length ? b.lines : undefined } }); onDone(r.rereview ? 'أُعيد الطلب لمسار الاعتماد' : 'حُفظ التعديل'); } catch (e) { fail(e); } };
  return <Modal title={`تعديل ${x.no}`} onClose={onClose} footer={<button className="btn primary" data-edit-save onClick={save}>حفظ وإرسال</button>}><div className="stack">
    <Field label="السبب"><textarea className="input" rows={2} value={b.reason} onChange={(e) => setB({ ...b, reason: e.target.value })} /></Field>
    {b.lines.map((l, i) => <div key={i} className="row"><span className="grow">{l.description}</span><input className="input num" style={{ width: 90 }} type="number" value={l.qty} onChange={(e) => { const ls = [...b.lines]; ls[i] = { ...l, qty: e.target.value }; setB({ ...b, lines: ls }); }} />{x.type === 'purchase' && <input className="input num" style={{ width: 110 }} type="number" value={l.unit_cost} onChange={(e) => { const ls = [...b.lines]; ls[i] = { ...l, unit_cost: e.target.value }; setB({ ...b, lines: ls }); }} />}</div>)}
    {['purchase'].includes(x.type) && <Field label="المورد"><input className="input" value={b.supplier} onChange={(e) => setB({ ...b, supplier: e.target.value })} /></Field>}
    {x.group === 'contract' && <Field label="قيمة العقد"><input className="input" type="number" value={b.value} onChange={(e) => setB({ ...b, value: e.target.value })} /></Field>}
    <Uploader kinds={['attachment', 'photo', 'quote']} value={files} onChange={setFiles} />
    {x.status === 'approved' && <Alert tone="warn">تغيير المبلغ أو الكمية أو المورد بعد الاعتماد يعيد الطلب للمراجعة حسب سياسة الشركة.</Alert>}
  </div></Modal>;
}

/* ================= العقود ================= */
export function CxContracts() {
  const f = query(); const r = useApi('/cx/contracts?' + qs(f), [qs(f)]);
  return (
    <>
      <Title sub="معتمد داخليًا ← أُرسل للطرف الآخر ← تم التوقيع ← ساري، مع تنبيه قرب الانتهاء وطلب التجديد">العقود</Title>
      <div className="row mb"><button className="btn primary" onClick={go('/cx/requests/new?type=contract_new')}><Plus size={16} /> طلب عقد جديد</button></div>
      {r.loading ? <Spinner /> : !r.data.length ? <Empty>لا توجد عقود</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>الرقم</th><th>العقد</th><th>الطرف الآخر</th><th>القيمة</th><th>من – إلى</th><th>الحالة</th><th>المتبقي</th></tr></thead>
        <tbody>{r.data.map((c) => <tr key={c.id} className="click" data-contract={c.no} onClick={() => navigate(`/cx/contracts/${c.id}`)}><td className="num"><b>{c.no}</b></td><td>{c.title}{c.parent_no && <div className="tiny muted">يجدد {c.parent_no}</div>}</td><td>{c.supplier}</td><td className="num">{sar(c.value_sar)}</td><td className="num small">{c.start_date} – {c.end_date}</td><td><Chip tone={CT_TONE[c.status]}>{c.status_ar}</Chip>{c.renewal && <div className="tiny">طلب تجديد {c.renewal.no}</div>}</td><td className="num">{c.days_left >= 0 ? <span style={c.expiring ? { color: 'var(--warn)', fontWeight: 700 } : null}>{c.days_left} يوم</span> : '—'}</td></tr>)}</tbody></table></div></div>}
    </>
  );
}
export function CxContract({ id }) {
  const me = useMe(); const r = useApi(`/cx/contracts/${id}`, [id]); const [send, setSend] = useState(false); const [link, setLink] = useState(null);
  if (r.loading && !r.data) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const d = r.data, c = d.contract;
  return (
    <>
      <Title sub={`${c.supplier} · ${sar(c.value_sar)}`}>{c.no} — {c.title}</Title>
      <div className="card ops-head">
        <div className="grow"><div className="row"><Chip tone={CT_TONE[c.status]}>{c.status_ar}</Chip>{c.expiring && <Chip tone="warn">ينتهي خلال {c.days_left} يومًا</Chip>}</div>
          <div className="cx-cstate mt">{['approved', 'sent', 'signed', 'active'].map((s, i) => <span key={s} className={['approved', 'sent', 'signed', 'active', 'renewed', 'expired'].indexOf(c.status) >= i ? 'on' : ''}>{({ approved: 'معتمد داخليًا', sent: 'أُرسل للطرف الآخر', signed: 'تم التوقيع', active: 'ساري' })[s]}</span>)}</div>
          <dl className="tk-dl mt"><dt>المدة</dt><dd>{c.start_date} ← {c.end_date}</dd><dt>النطاق</dt><dd>{c.scope}</dd>{c.project_code && <><dt>المشروع</dt><dd>{c.project_code}</dd></>}{c.parent_no && <><dt>يجدد</dt><dd>{c.parent_no}</dd></>}{d.request && <><dt>طلب الاعتماد</dt><dd><L to={`/cx/requests/${d.request.id}`}>{d.request.no}</L></dd></>}
            {d.approved_version && <><dt>النسخة المعتمدة</dt><dd>النسخة {d.approved_version.version} · <a href={fileUrl(d.approved_version.file_id)} target="_blank" rel="noreferrer">فتح</a> · <span className="num tiny">SHA-256 {d.approved_version.sha256.slice(0, 16)}…</span></dd></>}
            {c.sign_proof && <><dt>إثبات التوقيع</dt><dd>{c.sign_proof.signer_name}{c.sign_proof.signer_title && ` (${c.sign_proof.signer_title})`} · {dt(c.sign_proof.at)} · {c.sign_proof.method} · النسخة {c.sign_proof.version} · IP {c.sign_proof.ip || '—'}</dd></>}</dl></div>
        <div className="stack" style={{ minWidth: 210 }}>
          {d.can.send && <button className="btn primary" data-send-contract onClick={() => setSend(true)}><Send size={15} /> إرسال للطرف الآخر</button>}
          {d.can.renew && <button className="btn outline" data-renew onClick={go(`/cx/requests/new?type=contract_renew&contract_id=${c.id}`)}><Undo2 size={15} /> طلب تجديد</button>}
          {c.renewal_request && <L to={`/cx/requests/${c.renewal_request.id}`}>طلب التجديد {c.renewal_request.no}</L>}
          {d.renewals.map((x) => <L key={x.id} to={`/cx/contracts/${x.id}`}>العقد المجدد {x.no} ({x.status_ar})</L>)}
        </div>
      </div>
      {link && <Alert tone="good">رابط النسخة المعتمدة للطرف الآخر: <span className="num small" dir="ltr">{link}</span> <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link); toast('نُسخ'); }}><Copy size={13} /></button></Alert>}
      <div className="grid g2">
        <Card title="من اعتمد وأي نسخة" icon={ic(ShieldCheck)}>{!d.approvals.length ? <Empty>—</Empty> : <ul className="ops-trail">{d.approvals.map((a, i) => <li key={i}><b>{a.decision_ar}</b> — {a.user_name}{a.on_behalf_name && ` (نيابة عن ${a.on_behalf_name})`} · {a.step_label}{a.version && ` · النسخة ${a.version}`} <span className="num tiny muted">{dt(a.at)}</span>{a.comment && <div className="tiny">«{a.comment}»</div>}</li>)}</ul>}</Card>
        <Card title="سجل الإرسال" icon={ic(Send)}>{!d.sends.length ? <Empty>لم يُرسل بعد</Empty> : <ul className="ops-trail">{d.sends.map((s) => <li key={s.id}><b>{({ email: 'بريد', whatsapp: 'واتساب', link: 'رابط' })[s.channel]}</b> إلى {s.recipient} · النسخة {s.version} · {s.sent_by_name} <span className="num tiny muted">{dt(s.sent_at)}</span> <Chip tone={s.status === 'signed' ? 'good' : s.status === 'opened' ? 'info' : 'warn'}>{s.status_ar}</Chip>{s.opened_at && <div className="tiny">فُتح {dt(s.opened_at)}</div>}{s.signed_at && <div className="tiny">وُقّع {dt(s.signed_at)} — {s.signer_name}</div>}{s.token && <div className="tiny num" dir="ltr">{location.origin}/cs/{s.token}</div>}</li>)}</ul>}</Card>
      </div>
      <Card title="النسخ" icon={ic(FileSignature)}>{d.versions.map((v) => <div key={v.id} className="row cx-line"><b>النسخة {v.version}</b>{v.id === c.approved_version_id && <Chip tone="good">المعتمدة</Chip>}<a href={fileUrl(v.file_id)} target="_blank" rel="noreferrer">فتح</a><span className="tiny muted">{v.by_name} · {dt(v.created_at)} · {v.note || ''}</span></div>)}</Card>
      {send && <SendModal c={c} onClose={() => setSend(false)} onDone={(l) => { setSend(false); setLink(l); r.reload(); }} />}
    </>
  );
}
function SendModal({ c, onClose, onDone }) {
  const [b, setB] = useState({ channel: 'email', recipient: c.supplier_email || '' });
  const save = async () => { try { const r = await api(`/cx/contracts/${c.id}/send`, { method: 'POST', body: b }); toast(`أُرسلت النسخة ${r.version}`); onDone(location.origin + r.link); } catch (e) { fail(e); } };
  return <Modal title="إرسال النسخة المعتمدة للطرف الآخر" onClose={onClose} footer={<button className="btn primary" data-send-save onClick={save}>إرسال</button>}><div className="stack">
    <Field label="القناة"><select className="input" value={b.channel} onChange={(e) => setB({ ...b, channel: e.target.value })}><option value="email">بريد إلكتروني</option><option value="whatsapp">واتساب</option><option value="link">رابط آمن</option></select></Field>
    <Field label="المستلم"><input className="input" dir="ltr" value={b.recipient} onChange={(e) => setB({ ...b, recipient: e.target.value })} /></Field>
    <Alert tone="info">يُنشأ رابط آمن للنسخة المعتمدة يسجّل الفتح والتوقيع. أرسل الرابط عبر القناة المعتمدة لدى الشركة.</Alert></div></Modal>;
}
export function PublicContract({ token }) {
  const r = useApi(`/public/cs/${token}`); const [b, setB] = useState({ agree: false }); const [done, setDone] = useState(false);
  const sign = async () => { try { await api(`/public/cs/${token}/sign`, { method: 'POST', body: b }); setDone(true); } catch (e) { fail(e); } };
  return (
    <div className="public-wrap"><div className="card" style={{ maxWidth: 620, margin: '24px auto' }}>
      {r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : <div className="stack">
        <h2 style={{ margin: 0 }}>{r.data.title}</h2><div className="small">{r.data.company} ← {r.data.supplier} · رقم العقد {r.data.no} · النسخة {r.data.version}</div>
        <dl className="tk-dl"><dt>القيمة</dt><dd>{sar(r.data.value_sar)}</dd><dt>المدة</dt><dd>{r.data.start_date} ← {r.data.end_date}</dd><dt>النطاق</dt><dd>{r.data.scope}</dd><dt>بصمة الملف</dt><dd className="num tiny" dir="ltr">{r.data.sha256}</dd></dl>
        <a className="btn outline" href={`/api/public/cs/${token}/file`} target="_blank" rel="noreferrer"><FileSignature size={15} /> فتح نسخة العقد</a>
        {done || r.data.status === 'signed' ? <Alert tone="good">تم تسجيل التوقيع{r.data.signer_name ? ` باسم ${r.data.signer_name}` : ''}. شكرًا لكم.</Alert> : r.data.superseded ? <Alert tone="warn">صدرت نسخة أحدث — اطلب الرابط الجديد.</Alert> : <>
          <div className="grid g2"><Field label="اسم الموقّع"><input className="input" value={b.signer_name || ''} onChange={(e) => setB({ ...b, signer_name: e.target.value })} /></Field><Field label="الصفة"><input className="input" value={b.signer_title || ''} onChange={(e) => setB({ ...b, signer_title: e.target.value })} /></Field></div>
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={b.agree} onChange={(e) => setB({ ...b, agree: e.target.checked })} /> اطلعت على النسخة {r.data.version} وأوافق على توقيعها إلكترونيًا</label>
          <button className="btn primary" disabled={!b.agree} onClick={sign}>توقيع</button>
          <div className="tiny muted">يُسجَّل الاسم والوقت وIP والجهاز وبصمة الملف كإثبات.</div></>}
      </div>}
    </div></div>
  );
}

/* ================= التقارير ================= */
export function CxReports() {
  const r = useApi('/cx/dashboard'); const [f, setF] = useState({ from: '', to: '' });
  if (r.loading) return <Spinner />; if (r.error) return <Alert tone="bad">{r.error.message}</Alert>;
  const d = r.data;
  const X = [['custody', 'العُهد حسب الموظف والفرع'], ['stock', 'حركات المستودع وقطع الغيار'], ['parts', 'قطع الغيار المركبة على الأصول'], ['requests', 'الطلبات والموافقات'], ['contracts', 'العقود وتجديداتها']];
  return (
    <>
      <Title sub="كل رقم يفتح السجلات التي كوّنته">لوحة العُهد والطلبات</Title>
      <Tiles tiles={d.tiles} />
      <div className="grid g2">
        <Card title="الطلبات المعلّقة — عند من وقفت" icon={ic(Clock)}>{!d.waiting_on.length ? <Empty>لا توجد طلبات معلقة</Empty> : d.waiting_on.map((w) => <div key={w.membership_id} className="row cx-line"><b>{w.name}</b><div className="grow" /><L to={`/cx/requests?box=all&status=pending`}>{w.count} طلب</L>{w.overdue > 0 && <Chip tone="bad">{w.overdue} متأخر</Chip>}</div>)}</Card>
        <Card title="عقود قريبة من الانتهاء" icon={ic(FileSignature)}>{!d.expiring.length ? <Empty>لا يوجد</Empty> : d.expiring.map((c) => <div key={c.id} className="row cx-line"><L to={`/cx/contracts/${c.id}`}>{c.no}</L><span>{c.title}</span><div className="grow" /><Chip tone="warn">{c.days_left} يوم</Chip></div>)}</Card>
      </div>
      <Card title="تصدير Excel" icon={ic(FileSpreadsheet)}>
        <div className="row mb"><Field label="من"><input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field label="إلى"><input className="input" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></div>
        <div className="row">{X.map(([k, l]) => <a key={k} className="btn outline-good" data-cx-excel={k} href={`/api/cx/reports/${k}?${qs({ ...f, format: 'xlsx' })}&token=${auth.token}`}><FileSpreadsheet size={15} /> {l}</a>)}</div>
      </Card>
    </>
  );
}
export function CxDashboardOrHome() { const me = useMe(); return cxHas(me, 'reports') ? <CxReports /> : <CxHome />; }

/* ================= الإعدادات ================= */
export function CxSettings() {
  const f = useApi('/cx/flows'); const g = useApi('/cx/grants'); const s = useApi('/cx/settings'); const lk = useApi('/cx/lookups'); const [ef, setEf] = useState(null); const [eg, setEg] = useState(null);
  const saveS = async (b) => { try { await api('/cx/settings', { method: 'PUT', body: b }); toast('حُفظ'); s.reload(); } catch (e) { fail(e); } };
  const TL = { custody: 'العُهد', parts_issue: 'صرف قطع الغيار', stock_transfer: 'تحويل المخزون', purchase: 'الشراء', repair: 'الإصلاح', contract: 'العقود' };
  const ST = { manager: 'المدير المباشر', role: 'دور', user: 'مستخدم محدد', admin: 'مدير الشركة' };
  return (
    <>
      <Title sub="مسار الاعتماد حسب نوع الطلب والفرع والمشروع والقيمة، والمدير المباشر وصلاحيات كل مستخدم">إعداد المسارات والصلاحيات</Title>
      <Card title="مسارات الاعتماد" icon={ic(ShieldCheck)} actions={<button className="btn sm primary" onClick={() => setEf({ req_type: 'custody', name: '', steps: [{ label: 'المدير المباشر', type: 'manager' }] })}><Plus size={14} /> مسار</button>}>
        {f.data?.map((x) => <div key={x.id} className="row cx-line"><b>{TL[x.req_type]}</b><span>{x.name}</span><span className="tiny muted">{[x.branch_name, x.project_code, x.min_amount_halalas && `من ${n(x.min_amount_halalas / 100)}`, x.max_amount_halalas && `حتى ${n(x.max_amount_halalas / 100)}`].filter(Boolean).join(' · ') || 'كل الفروع والقيم'}</span><div className="grow" /><span className="small">{x.steps.map((s) => s.label).join(' ← ')}</span><button className="btn sm outline" onClick={() => setEf(x)}>تعديل</button></div>)}
      </Card>
      <Card title="الموظفون: المدير المباشر والصلاحيات" icon={ic(User)}>{g.data && <div className="tscroll"><table className="t"><thead><tr><th>الموظف</th><th>القسم</th><th>المدير المباشر</th><th>الصلاحيات</th><th /></tr></thead><tbody>{g.data.members.map((m) => <tr key={m.id}><td><b>{m.name}</b><div className="tiny muted">{m.email}</div></td><td className="small">{m.department || '—'}{m.job_title && ` · ${m.job_title}`}</td><td>{m.manager_name || '—'}</td><td className="small">{m.perms.map((p) => g.data.perms.find((x) => x.key === p)?.label.split(':')[0]).join('، ') || 'رفع الطلبات فقط'}</td><td><button className="btn sm outline" onClick={() => setEg(m)}>تعديل</button></td></tr>)}</tbody></table></div>}</Card>
      {s.data && <Card title="السياسات" icon={ic(Settings2)}><div className="row">
        <Field label="مهلة المعتمد قبل التنبيه (ساعة)"><input className="input num" type="number" defaultValue={s.data.sla_hours} onBlur={(e) => saveS({ sla_hours: e.target.value })} /></Field>
        <Field label="عند تغيّر المبلغ/الكمية/المورد بعد الاعتماد"><select className="input" defaultValue={s.data.rereview} onChange={(e) => saveS({ rereview: e.target.value })}><option value="increase">يعاد للمراجعة عند الزيادة أو تغيير المورد</option><option value="any">يعاد للمراجعة عند أي تغيير</option><option value="none">لا يعاد</option></select></Field>
        <Field label="تنبيه قبل انتهاء العقد (يوم)"><input className="input num" type="number" defaultValue={s.data.contract_alert_days} onBlur={(e) => saveS({ contract_alert_days: e.target.value })} /></Field></div></Card>}
      {ef && <FlowModal f={ef} lk={lk.data} onClose={() => setEf(null)} onDone={() => { setEf(null); f.reload(); }} TL={TL} ST={ST} />}
      {eg && <GrantModal m={eg} meta={g.data} lk={lk.data} onClose={() => setEg(null)} onDone={() => { setEg(null); g.reload(); }} />}
    </>
  );
}
function FlowModal({ f, lk, onClose, onDone, TL, ST }) {
  const [b, setB] = useState({ ...f, min_amount: f.min_amount_halalas ? f.min_amount_halalas / 100 : '', max_amount: f.max_amount_halalas ? f.max_amount_halalas / 100 : '' });
  const setStep = (i, k, v) => { const s = [...b.steps]; s[i] = { ...s[i], [k]: v }; setB({ ...b, steps: s }); };
  const save = async () => { try { await api(f.id ? `/cx/flows/${f.id}` : '/cx/flows', { method: f.id ? 'PUT' : 'POST', body: { ...b, min_amount_halalas: b.min_amount ? Number(b.min_amount) * 100 : null, max_amount_halalas: b.max_amount ? Number(b.max_amount) * 100 : null, steps: b.steps.map((s) => ({ ...s, min_amount_halalas: s.min_amount ? Number(s.min_amount) * 100 : s.min_amount_halalas })) } }); onDone(); } catch (e) { fail(e); } };
  return <Modal title="مسار اعتماد" onClose={onClose} wide footer={<button className="btn primary" onClick={save}>حفظ</button>}><div className="stack">
    <div className="grid g2"><Field label="نوع الطلب"><select className="input" value={b.req_type} onChange={(e) => setB({ ...b, req_type: e.target.value })}>{Object.entries(TL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field><Field label="اسم المسار"><input className="input" value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
      <Field label="الفرع"><select className="input" value={b.branch_id || ''} onChange={(e) => setB({ ...b, branch_id: e.target.value })}><option value="">الكل</option>{lk?.branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="المشروع"><select className="input" value={b.project_id || ''} onChange={(e) => setB({ ...b, project_id: e.target.value })}><option value="">الكل</option>{lk?.projects.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}</select></Field>
      <Field label="من قيمة (ر.س)"><input className="input" type="number" value={b.min_amount} onChange={(e) => setB({ ...b, min_amount: e.target.value })} /></Field><Field label="إلى قيمة (ر.س)"><input className="input" type="number" value={b.max_amount} onChange={(e) => setB({ ...b, max_amount: e.target.value })} /></Field></div>
    <b>الخطوات بالترتيب</b>
    {b.steps.map((s, i) => <div key={i} className="row"><span className="num">{i + 1}</span><input className="input" placeholder="اسم الخطوة" value={s.label} onChange={(e) => setStep(i, 'label', e.target.value)} /><select className="input" value={s.type} onChange={(e) => setStep(i, 'type', e.target.value)}>{Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {s.type === 'role' && <select className="input" value={s.value || ''} onChange={(e) => setStep(i, 'value', e.target.value)}>{[['line_manager', 'مدير معتمد'], ['procurement', 'المشتريات'], ['finance', 'المالية'], ['project_manager', 'مدير المشروع'], ['storekeeper', 'أمين مستودع'], ['hr_officer', 'الموارد البشرية']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
      {s.type === 'user' && <select className="input" value={s.value || ''} onChange={(e) => setStep(i, 'value', e.target.value)}><option value="">اختر</option>{lk?.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}
      <input className="input num" style={{ width: 130 }} type="number" placeholder="فقط فوق (ر.س)" value={s.min_amount ?? (s.min_amount_halalas ? s.min_amount_halalas / 100 : '')} onChange={(e) => setStep(i, 'min_amount', e.target.value)} /><button className="btn sm" onClick={() => setB({ ...b, steps: b.steps.filter((_, j) => j !== i) })}><X size={14} /></button></div>)}
    <button className="btn sm outline" onClick={() => setB({ ...b, steps: [...b.steps, { label: '', type: 'role', value: 'line_manager' }] })}><Plus size={14} /> خطوة</button>
  </div></Modal>;
}
function GrantModal({ m, meta, lk, onClose, onDone }) {
  const [b, setB] = useState({ perms: m.perms, warehouse_ids: m.warehouse_ids, manager_membership_id: m.manager_membership_id || '', department: m.department || '', employee_no: m.employee_no || '', job_title: m.job_title || '' });
  const tog = (k, v) => setB({ ...b, [k]: b[k].includes(v) ? b[k].filter((x) => x !== v) : [...b[k], v] });
  const save = async () => { try { await api(`/cx/grants/${m.id}`, { method: 'PUT', body: m.admin ? { manager_membership_id: b.manager_membership_id, department: b.department, employee_no: b.employee_no, job_title: b.job_title } : b }); toast('حُفظ'); onDone(); } catch (e) { fail(e); } };
  return <Modal title={m.name} onClose={onClose} wide footer={<button className="btn primary" onClick={save}>حفظ</button>}><div className="stack">
    <div className="grid g2"><Field label="المدير المباشر"><select className="input" value={b.manager_membership_id} onChange={(e) => setB({ ...b, manager_membership_id: e.target.value })}><option value="">—</option>{lk?.members.filter((x) => x.id !== m.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="القسم"><input className="input" value={b.department} onChange={(e) => setB({ ...b, department: e.target.value })} /></Field><Field label="الرقم الوظيفي"><input className="input" value={b.employee_no} onChange={(e) => setB({ ...b, employee_no: e.target.value })} /></Field><Field label="المسمى"><input className="input" value={b.job_title} onChange={(e) => setB({ ...b, job_title: e.target.value })} /></Field></div>
    {!m.admin && <><Field label="الصلاحيات">{meta.perms.map((p) => <label key={p.key} className="row small" style={{ gap: 6 }}><input type="checkbox" checked={b.perms.includes(p.key)} onChange={() => tog('perms', p.key)} /> {p.label}</label>)}</Field>
      {b.perms.includes('store') && <Field label="المستودعات (فارغ = الكل)"><div className="row">{meta.warehouses.map((w) => <label key={w.id} className="row small" style={{ gap: 4 }}><input type="checkbox" checked={b.warehouse_ids.includes(w.id)} onChange={() => tog('warehouse_ids', w.id)} /> {w.name}</label>)}</div></Field>}</>}
  </div></Modal>;
}
