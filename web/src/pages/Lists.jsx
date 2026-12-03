import React, { useState } from 'react';
import { Users, Truck, Plus, Upload, FileSpreadsheet, Printer, Pencil, Trash2, PauseCircle, PlayCircle, KeyRound, Download, CheckCircle2, AlertTriangle, XCircle, Receipt, FileText, Copy, Wrench } from 'lucide-react';
import { api, useApi, navigate, liters, sar, n, dt, dOnly, today, fail, toast, auth, PRODUCTS } from '../lib.js';
import { Chip, Spinner, Empty, Modal, Field, Alert } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';

/* ================================================================== */
/* مكونات صفحة القائمة الموحدة: شريط الإحصاءات ← الفلاتر ← الأدوات ← الجدول */
/* ================================================================== */
export function StatBar({ icon: I, items }) {
  return <div className="statbar">{I && <span className="sb-ico"><I size={18} /></span>}{items.map(([l, v], i) => <span key={i} className="sb-item">{l} <b className="num">{v}</b></span>)}</div>;
}

export function FilterCard({ fields, value, onApply }) {
  const [d, setD] = useState(value);
  const set = (k, v) => setD({ ...d, [k]: v });
  return (
    <div className="card fcard no-print">
      <div className="fgrid">{fields.map((f) => (
        <label key={f.key} className="field"><span>{f.label}</span>
          {f.type === 'select' ? <select className="input" value={d[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}><option value="">{f.placeholder || 'الكل'}</option>{f.options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            : <input className="input" type={f.type || 'text'} placeholder={f.placeholder || f.label} value={d[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onApply(d)} />}
        </label>))}</div>
      <div className="row fbtns"><button className="btn primary wide" onClick={() => onApply(d)}>تطبيق</button><button className="btn wide" onClick={() => { const z = Object.fromEntries(fields.map((f) => [f.key, ''])); setD(z); onApply(z); }}>إلغاء</button></div>
    </div>
  );
}

export function DataTable({ columns, rows, actions, selectable, selected = [], onSelect, empty = 'لا توجد بيانات' }) {
  const all = selectable && rows.length > 0 && rows.every((r) => selected.includes(r.id));
  return (
    <div className="card dtable"><div className="tscroll"><table className="t">
      <thead><tr>{selectable && <th className="no-print" style={{ width: 36 }}><input type="checkbox" checked={all} onChange={() => onSelect(all ? [] : rows.map((r) => r.id))} /></th>}<th style={{ width: 44 }}>#</th>
        {columns.map((c) => <th key={c.key}>{c.label}</th>)}{actions && <th className="no-print">الخيارات</th>}</tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={r.id || i} className={selected.includes(r.id) ? 'sel' : ''}>
          {selectable && <td className="no-print"><input type="checkbox" checked={selected.includes(r.id)} onChange={() => onSelect(selected.includes(r.id) ? selected.filter((x) => x !== r.id) : [...selected, r.id])} /></td>}
          <td className="num muted">{i + 1}</td>
          {columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : r[c.key] ?? '—'}</td>)}
          {actions && <td className="no-print"><div className="row" style={{ gap: 2, flexWrap: 'nowrap' }}>{actions(r)}</div></td>}
        </tr>))}</tbody></table></div>{!rows.length && <Empty>{empty}</Empty>}</div>
  );
}

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
const STATE_TONE = { valid: 'good', expiring: 'warn', expired: 'bad', missing: '' };
const STATE_AR = { valid: 'سارية', expiring: 'تنتهي قريبًا', expired: 'منتهية', missing: 'غير مسجلة' };
const IconBtn = ({ title, onClick, children }) => <button className="btn ghost sm icon-btn" title={title} aria-label={title} onClick={onClick}>{children}</button>;

/* ================================================================== */
/* رفع ملف: تنزيل النموذج ← فحص كل صف ← اعتماد الصفوف السليمة              */
/* ================================================================== */
function ImportModal({ kind, onClose, onDone }) {
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const base = kind === 'drivers' ? '/carrier/drivers' : '/carrier/vehicles';
  const send = async (commit) => {
    if (!file) return fail('اختر الملف'); setBusy(true);
    try { const fd = new FormData(); fd.append('file', file); const r = await api(`${base}-import${commit ? '?commit=1' : ''}`, { method: 'POST', form: fd }); commit ? (setDone(r), onDone()) : setCheck(r); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const ST = { new: ['good', 'جديد'], duplicate: ['warn', 'مسجل مسبقًا — يُتخطى'], error: ['bad', 'خطأ'] };
  return (
    <Modal title={kind === 'drivers' ? 'رفع ملف السائقين' : 'رفع ملف المركبات'} wide onClose={onClose}>
      {done ? <div className="stack">
        <Alert tone="good">أُضيف <b>{kind === 'drivers' ? done.created.length : done.created}</b> {kind === 'drivers' ? 'سائق' : 'مركبة'}. تُخطي {done.duplicate} مسجل مسبقًا و{done.error} صف به خطأ.</Alert>
        {kind === 'drivers' && done.created.length > 0 && <><div className="small">أكواد التفعيل: يدخل كل سائق تطبيق فيول آب بجواله وكوده.</div>
          <div className="tscroll" style={{ maxHeight: 300 }}><table className="t"><thead><tr><th>السائق</th><th>الجوال</th><th>كود التفعيل</th></tr></thead><tbody>{done.created.map((d) => <tr key={d.id}><td>{d.name}</td><td className="num">{d.phone}</td><td className="num"><b>{d.activation_code}</b></td></tr>)}</tbody></table></div>
          <button className="btn" onClick={() => { navigator.clipboard?.writeText(done.created.map((d) => `${d.name}\t${d.phone}\t${d.activation_code}`).join('\n')); toast('نُسخت الأكواد'); }}><Copy size={14} /> نسخ الأكواد</button></>}
        <button className="btn primary" onClick={onClose}>تم</button></div>
      : <div className="stack">
        <div className="steps3"><span className="on">١ نزّل النموذج</span><span className={file ? 'on' : ''}>٢ ارفع الملف وافحصه</span><span className={check ? 'on' : ''}>٣ اعتمد الصفوف السليمة</span></div>
        <div className="row"><a className="btn" href={`/api${base}-template?token=${auth.token}`}><Download size={15} /> نموذج Excel</a><span className="small muted">يقبل Excel ‎(.xlsx)‎ أو CSV حتى 2,000 صف. الأعمدة موضحة في ورقة «التعليمات» داخل النموذج.</span></div>
        <label className="scan" style={{ display: 'block', cursor: 'pointer', padding: 18 }}><Upload size={26} color="var(--brand)" />
          <div style={{ fontWeight: 600, margin: '6px 0' }}>{file ? file.name : 'اختر الملف'}</div>
          <input type="file" accept=".xlsx,.csv" hidden onChange={(e) => { setFile(e.target.files[0] || null); setCheck(null); }} /></label>
        {!check ? <button className="btn primary" disabled={!file || busy} onClick={() => send(false)}>{busy ? 'جارٍ الفحص…' : 'فحص الملف'}</button> : <>
          <div className="row"><Chip>الصفوف {check.summary.total}</Chip><Chip tone="good">جديد {check.summary.new}</Chip><Chip tone="warn">مسجل مسبقًا {check.summary.duplicate}</Chip><Chip tone="bad">أخطاء {check.summary.error}</Chip></div>
          <div className="tscroll" style={{ maxHeight: 340 }}><table className="t"><thead><tr><th>الصف</th>{kind === 'drivers' ? <><th>الاسم</th><th>الجوال</th><th>الرخصة</th><th>الانتهاء</th></> : <><th>اللوحة</th><th>السعة</th><th>الوقود</th><th>الوثائق</th></>}<th>النتيجة</th></tr></thead>
            <tbody>{check.rows.map((r) => <tr key={r.row}><td className="num">{r.row}</td>
              {kind === 'drivers' ? <><td>{r.data.name || '—'}</td><td className="num">{r.data.phone || r.data.phone_raw || '—'}</td><td className="num">{r.data.license_no || '—'}</td><td className="num">{r.data.license_expiry || '—'}</td></>
                : <><td>{r.data.plate || '—'}</td><td className="num">{r.data.capacity_liters ? n(r.data.capacity_liters) : '—'}</td><td className="small">{r.data.products_ar || '—'}</td><td className="num">{r.data.docs_valid_until || '—'}</td></>}
              <td><Chip tone={ST[r.status][0]}>{ST[r.status][1]}</Chip>{r.existing && <div className="tiny muted">{r.existing}</div>}{r.errors.map((e) => <div key={e} className="tiny" style={{ color: 'var(--bad)' }}>{e}</div>)}{r.warnings.map((e) => <div key={e} className="tiny" style={{ color: 'var(--warn)' }}>{e}</div>)}</td></tr>)}</tbody></table></div>
          <div className="row"><button className="btn" onClick={() => setCheck(null)}>ملف آخر</button><div className="grow" /><button className="btn primary" disabled={!check.summary.new || busy} onClick={() => send(true)}>اعتماد {check.summary.new} {kind === 'drivers' ? 'سائق' : 'مركبة'}</button></div></>}
      </div>}
    </Modal>
  );
}

/* ================================================================== */
/* السائقون                                                             */
/* ================================================================== */
export function DriversList() {
  const me = useMe();
  const [f, setF] = useState({});
  const r = useApi('/carrier/drivers?' + qsOf(f), [qsOf(f)]);
  const [modal, setModal] = useState(null);
  const manage = can(me, 'carrier.fleet');
  const act = async (path, body, msg, method = 'POST') => { try { const x = await api(path, { method, body }); toast(msg); r.reload(); return x; } catch (e) { fail(e); } };
  const code = async (d) => { if (!confirm(`إصدار كود تفعيل جديد لـ${d.name}؟ يتوقف الكود القديم.`)) return; const x = await act(`/carrier/drivers/${d.id}/code`, {}, 'صدر كود جديد'); if (x) alert(`كود التفعيل الجديد لـ${d.name}: ${x.activation_code}`); };
  const s = r.data?.stats;
  return (
    <>
      <Title>السائقون</Title>
      <div className="row mb no-print">{s && <StatBar icon={Users} items={[['عدد السائقين', s.total], ['نشط', s.active], ['غير نشط', s.inactive], ['في رحلة', s.on_trip], ['لم يُفعَّل', s.not_activated]]} />}<div className="grow" />
        {manage && <><button className="btn outline" onClick={() => setModal({ type: 'import' })}><Upload size={16} /> رفع ملف السائقين</button><button className="btn outline" onClick={() => setModal({ type: 'edit' })}><Plus size={16} /> إضافة سائق</button></>}</div>
      <FilterCard value={f} onApply={setF} fields={[
        { key: 'status', label: 'الحالة', type: 'select', placeholder: 'اختر الحالة', options: [['active', 'نشط'], ['suspended', 'غير نشط'], ['on_trip', 'في رحلة'], ['not_activated', 'لم يُفعَّل التطبيق']] },
        { key: 'license', label: 'الرخصة', type: 'select', placeholder: 'كل الرخص', options: [['valid', 'سارية'], ['expiring', 'تنتهي خلال 30 يومًا'], ['expired', 'منتهية'], ['missing', 'غير مسجلة']] },
        { key: 'q', label: 'بحث', placeholder: 'الاسم أو الجوال أو الرخصة أو اللوحة' },
        { key: 'from', label: 'تاريخ الإضافة من', type: 'date' }, { key: 'to', label: 'إلى', type: 'date' }]} />
      <div className="row toolbar no-print"><div className="grow" /><a className="btn outline-good" href={`/api/carrier/drivers?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> اكسيل</a><button className="btn outline" onClick={() => print()}><Printer size={16} /> طباعة</button></div>
      {!r.data ? <Spinner /> : <DataTable rows={r.data.rows} columns={[
        { key: 'name', label: 'اسم السائق', render: (d) => <b>{d.name}</b> }, { key: 'phone', label: 'رقم الجوال', num: true }, { key: 'license_no', label: 'رقم الرخصة', num: true },
        { key: 'license_expiry', label: 'انتهاء الرخصة', render: (d) => <><span className="num">{d.license_expiry || '—'}</span>{d.license_state !== 'valid' && <div><Chip tone={STATE_TONE[d.license_state]}>{STATE_AR[d.license_state]}</Chip></div>}</> },
        { key: 'internal_no', label: 'الرقم الداخلي', num: true }, { key: 'activation_code', label: 'كود التفعيل', render: (d) => <><b className="num">{d.activation_code || '—'}</b>{!d.activated && <div className="tiny muted">لم يُفعَّل</div>}</> },
        { key: 'last_plate', label: 'المركبة', render: (d) => d.current_trip ? <><span>{d.last_plate}</span><div className="tiny" style={{ color: 'var(--brand)' }}>{d.current_trip}</div></> : d.last_plate || '—' },
        { key: 'trips_done', label: 'رحلات منفذة', num: true }, { key: 'status', label: 'الحالة', render: (d) => <><b style={{ color: d.status === 'active' ? 'var(--good)' : 'var(--bad)' }}>{d.status === 'active' ? 'نشط' : 'غير نشط'}</b>{d.ops_blockers?.map((x) => <a key={x} className="tiny" style={{ display: 'block', color: 'var(--warn)' }} href={`/ops/profile/driver/${d.id}`} onClick={(e) => { e.preventDefault(); navigate(`/ops/profile/driver/${d.id}`); }}>{x}</a>)}</> }]}
        actions={manage && ((d) => <>
          <IconBtn title="تعديل" onClick={() => setModal({ type: 'edit', d })}><Pencil size={16} /></IconBtn>
          <IconBtn title="كود تفعيل جديد" onClick={() => code(d)}><KeyRound size={16} /></IconBtn>
          <IconBtn title={d.status === 'active' ? 'إيقاف' : 'تفعيل'} onClick={() => act(`/carrier/drivers/${d.id}/status`, { status: d.status === 'active' ? 'suspended' : 'active' }, d.status === 'active' ? 'أُوقف السائق' : 'فُعّل السائق')}>{d.status === 'active' ? <PauseCircle size={16} /> : <PlayCircle size={16} />}</IconBtn>
          <IconBtn title="حذف" onClick={() => confirm(`حذف ${d.name}؟`) && act(`/carrier/drivers/${d.id}`, undefined, 'حُذف السائق', 'DELETE')}><Trash2 size={16} color="var(--bad)" /></IconBtn></>)} />}
      {modal?.type === 'import' && <ImportModal kind="drivers" onClose={() => setModal(null)} onDone={r.reload} />}
      {modal?.type === 'edit' && <Modal title={modal.d ? `تعديل ${modal.d.name}` : 'إضافة سائق'} onClose={() => setModal(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
          try { const x = await api(modal.d ? `/carrier/drivers/${modal.d.id}` : '/carrier/drivers', { method: modal.d ? 'PUT' : 'POST', body: b }); setModal(null); r.reload(); toast('تم الحفظ'); if (x.activation_code) alert(`كود تفعيل السائق: ${x.activation_code}\nيدخل به تطبيق فيول آب مع رقم جواله.`); } catch (err) { fail(err); } }}>
        <div className="grid g2"><Field label="اسم السائق"><input name="name" className="input" required defaultValue={modal.d?.name} /></Field><Field label="رقم الجوال"><input name="phone" className="input" required defaultValue={modal.d?.phone} placeholder="05XXXXXXXX" /></Field>
          <Field label="رقم الهوية"><input name="national_id" className="input" defaultValue={modal.d?.national_id || ''} /></Field><Field label="رقم الرخصة"><input name="license_no" className="input" defaultValue={modal.d?.license_no || ''} /></Field>
          <Field label="انتهاء الرخصة"><input name="license_expiry" type="date" className="input" defaultValue={modal.d?.license_expiry || ''} /></Field><Field label="الرقم الداخلي"><input name="internal_no" className="input" defaultValue={modal.d?.internal_no || ''} /></Field></div>
        <button className="btn primary">حفظ</button></form></Modal>}
    </>
  );
}

/* ================================================================== */
/* المركبات                                                             */
/* ================================================================== */
export function VehiclesList() {
  const me = useMe();
  const [f, setF] = useState({});
  const r = useApi('/carrier/vehicles?' + qsOf(f), [qsOf(f)]);
  const [sel, setSel] = useState([]);
  const [modal, setModal] = useState(null);
  const manage = can(me, 'carrier.fleet');
  const bulk = async (status) => { try { const x = await api('/carrier/vehicles-bulk-status', { method: 'POST', body: { ids: sel, status } }); toast(`حُدّثت ${x.updated} مركبة${x.blocked.length ? ` · تُخطيت ${x.blocked.join('، ')} لأنها في رحلة` : ''}`); setSel([]); r.reload(); } catch (e) { fail(e); } };
  const del = async (v) => { if (!confirm(`حذف ${v.plate}؟`)) return; try { await api('/carrier/vehicles/' + v.id, { method: 'DELETE' }); toast('حُذفت'); r.reload(); } catch (e) { fail(e); } };
  const s = r.data?.stats;
  return (
    <>
      <Title>المركبات</Title>
      <div className="row mb no-print">{s && <StatBar icon={Truck} items={[['المركبات', s.total], ['نشط', s.active], ['غير نشط', s.inactive], ['في رحلة', s.on_trip], ['السعة النشطة', liters(s.capacity_ml) + ' لتر']]} />}<div className="grow" />
        {manage && <><button className="btn outline" onClick={() => setModal({ type: 'import' })}><Upload size={16} /> رفع ملف المركبات</button><button className="btn outline" onClick={() => setModal({ type: 'edit' })}><Plus size={16} /> إضافة مركبة</button></>}</div>
      <FilterCard value={f} onApply={(x) => { setF(x); setSel([]); }} fields={[
        { key: 'product', label: 'نوع الوقود', type: 'select', placeholder: 'نوع الوقود', options: Object.entries(PRODUCTS) },
        { key: 'status', label: 'الحالة', type: 'select', placeholder: 'اختر الحالة', options: [['active', 'نشطة'], ['maintenance', 'صيانة'], ['suspended', 'موقوفة'], ['on_trip', 'في رحلة']] },
        { key: 'docs', label: 'الوثائق', type: 'select', placeholder: 'كل الوثائق', options: [['valid', 'سارية'], ['expiring', 'تنتهي خلال 30 يومًا'], ['expired', 'منتهية'], ['missing', 'غير مسجلة']] },
        { key: 'q', label: 'بحث', placeholder: 'اللوحة أو الرقم الداخلي أو الماركة' }]} />
      <div className="row toolbar no-print">
        {manage && sel.length > 0 && <><span className="small"><b>{sel.length}</b> محددة:</span><button className="btn outline-good sm" onClick={() => bulk('active')}><PlayCircle size={14} /> تنشيط</button><button className="btn outline sm" onClick={() => bulk('maintenance')}><Wrench size={14} /> صيانة</button><button className="btn outline sm" onClick={() => bulk('suspended')}><PauseCircle size={14} /> إيقاف</button></>}
        <div className="grow" /><a className="btn outline-good" href={`/api/carrier/vehicles?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> اكسيل</a><button className="btn outline" onClick={() => print()}><Printer size={16} /> طباعة</button></div>
      {!r.data ? <Spinner /> : <DataTable rows={r.data.rows} selectable={manage} selected={sel} onSelect={setSel} columns={[
        { key: 'plate', label: 'لوحة المركبة', render: (v) => <b>{v.plate}</b> }, { key: 'internal_no', label: 'الرقم الداخلي', num: true }, { key: 'vehicle_type', label: 'نوع المركبة' },
        { key: 'make', label: 'الماركة' }, { key: 'model', label: 'الموديل' }, { key: 'capacity_ml', label: 'السعة (لتر)', num: true, render: (v) => liters(v.capacity_ml) }, { key: 'products_ar', label: 'نوع الوقود' },
        { key: 'docs_valid_until', label: 'انتهاء الوثائق', render: (v) => <><span className="num">{v.docs_valid_until || '—'}</span>{v.docs_state !== 'valid' && <div><Chip tone={STATE_TONE[v.docs_state]}>{STATE_AR[v.docs_state]}</Chip></div>}</> },
        { key: 'trips_done', label: 'رحلات', num: true }, { key: 'delivered_ml', label: 'المسلّم (لتر)', num: true, render: (v) => liters(v.delivered_ml) },
        { key: 'status', label: 'الحالة', render: (v) => <><b style={{ color: v.status === 'active' ? 'var(--good)' : v.status === 'maintenance' ? 'var(--warn)' : 'var(--bad)' }}>{{ active: 'نشطة', maintenance: 'صيانة', suspended: 'موقوفة' }[v.status]}</b>{v.current_trip && <div className="tiny" style={{ color: 'var(--brand)' }}>{v.current_trip}</div>}{v.ops_blockers?.map((x) => <a key={x} className="tiny" style={{ display: 'block', color: 'var(--warn)' }} href={`/ops/profile/vehicle/${v.id}`} onClick={(e) => { e.preventDefault(); navigate(`/ops/profile/vehicle/${v.id}`); }}>{x}</a>)}</> }]}
        actions={manage && ((v) => <><IconBtn title="تعديل" onClick={() => setModal({ type: 'edit', v })}><Pencil size={16} /></IconBtn><IconBtn title="حذف" onClick={() => del(v)}><Trash2 size={16} color="var(--bad)" /></IconBtn></>)} />}
      {modal?.type === 'import' && <ImportModal kind="vehicles" onClose={() => setModal(null)} onDone={r.reload} />}
      {modal?.type === 'edit' && <Modal title={modal.v ? `تعديل ${modal.v.plate}` : 'إضافة مركبة'} onClose={() => setModal(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); const fd = new FormData(e.target); const b = Object.fromEntries(fd); b.products = fd.getAll('products');
          try { await api(modal.v ? `/carrier/vehicles/${modal.v.id}` : '/carrier/vehicles', { method: modal.v ? 'PUT' : 'POST', body: b }); setModal(null); r.reload(); toast('تم الحفظ'); } catch (err) { fail(err); } }}>
        <div className="grid g2"><Field label="لوحة المركبة"><input name="plate" className="input" required defaultValue={modal.v?.plate} /></Field><Field label="السعة باللتر"><input name="capacity_liters" type="number" className="input" required defaultValue={modal.v ? modal.v.capacity_ml / 1000 : ''} /></Field>
          <Field label="نوع المركبة"><input name="vehicle_type" className="input" defaultValue={modal.v?.vehicle_type || 'صهريج'} /></Field><Field label="الرقم الداخلي"><input name="internal_no" className="input" defaultValue={modal.v?.internal_no || ''} /></Field>
          <Field label="الماركة"><input name="make" className="input" defaultValue={modal.v?.make || ''} /></Field><Field label="الموديل"><input name="model" className="input" defaultValue={modal.v?.model || ''} /></Field>
          <Field label="انتهاء الوثائق"><input name="docs_valid_until" type="date" className="input" defaultValue={modal.v?.docs_valid_until || ''} /></Field>
          <Field label="نوع الوقود"><div className="row">{Object.entries(PRODUCTS).map(([k, l]) => <label key={k} className="row small"><input type="checkbox" name="products" value={k} defaultChecked={(modal.v?.products || 'diesel').split(',').includes(k)} /> {l}</label>)}</div></Field></div>
        <button className="btn primary">حفظ</button></form></Modal>}
    </>
  );
}

/* ================================================================== */
/* الفواتير الضريبية (العميل)                                            */
/* ================================================================== */
export function InvoicesList() {
  const [f, setF] = useState({});
  const r = useApi('/invoices?' + qsOf(f), [qsOf(f)]);
  const s = r.data?.stats;
  const S = (h) => sar(h ?? 0);
  return (
    <>
      <Title>الفواتير الضريبية</Title>
      {s && <div className="mb no-print"><StatBar icon={Receipt} items={[['الفواتير', s.count], ['قبل الضريبة', S(s.before_vat_halalas) + ' ر.س'], ['الضريبة', S(s.vat_halalas) + ' ر.س'], ['الإجمالي', S(s.total_halalas) + ' ر.س'], ['المتبقي', S(s.outstanding_halalas) + ' ر.س']]} /></div>}
      <FilterCard value={f} onApply={setF} fields={[
        { key: 'carrier_id', label: 'الناقل', type: 'select', placeholder: 'كل الناقلين', options: (r.data?.carriers || []).map((c) => [c.id, c.name_ar]) },
        { key: 'from', label: 'تاريخ من', type: 'date' }, { key: 'to', label: 'تاريخ إلى', type: 'date' },
        { key: 'status', label: 'الحالة', type: 'select', placeholder: 'اختر الحالة', options: [['صادرة', 'صادرة'], ['مسددة', 'مسددة'], ['مسددة جزئيًا', 'مسددة جزئيًا'], ['متأخرة', 'متأخرة']] }]} />
      <div className="row toolbar no-print"><div className="grow" /><a className="btn outline-good" href={`/api/invoices?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> اكسيل</a><button className="btn outline" onClick={() => print()}><Printer size={16} /> طباعة</button></div>
      {!r.data ? <Spinner /> : <DataTable rows={r.data.rows} empty="لا توجد فواتير" columns={[
        { key: 'number', label: 'رقم الفاتورة', render: (i) => <b className="num">{i.number}</b> }, { key: 'invoice_type', label: 'نوع الفاتورة' }, { key: 'document_type', label: 'نوع المستند' },
        { key: 'issued_at', label: 'التاريخ', render: (i) => <span className="num small">{dt(i.issued_at)}</span> }, { key: 'trip_number', label: 'الرحلة / الناقل', render: (i) => <><span className="num small">{i.trip_number}</span><div className="tiny muted">{i.carrier_name}</div></> },
        { key: 'before_vat_halalas', label: 'المبلغ قبل الضريبة', num: true, render: (i) => S(i.before_vat_halalas) + ' ريال' }, { key: 'vat_halalas', label: 'الضريبة', num: true, render: (i) => S(i.vat_halalas) + ' ريال' },
        { key: 'total_halalas', label: 'الإجمالي شامل الضريبة', num: true, render: (i) => <b>{S(i.total_halalas)} ريال</b> },
        { key: 'status_ar', label: 'الحالة', render: (i) => <b style={{ color: i.status_ar === 'مسددة' ? 'var(--good)' : i.status_ar === 'متأخرة' ? 'var(--bad)' : 'var(--warn)' }}>{i.status_ar}</b> },
        { key: 'pdf', label: 'الفاتورة', render: (i) => <a className="pdf-btn" href={`/api/invoices/${i.id}/print?token=${auth.token}`} target="_blank" rel="noreferrer" title="فتح الفاتورة PDF">PDF</a> }]} />}
    </>
  );
}
