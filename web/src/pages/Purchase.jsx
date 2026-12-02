import React, { useEffect, useState } from 'react';
import { FileStack, Plus, FileSpreadsheet, Printer, Eye, Lock, Pencil, Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api, useApi, navigate, liters, n, dt, dOnly, today, fail, toast, auth, PRODUCTS } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { StatBar, FilterCard, DataTable } from './Lists.jsx';

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
const LEVEL_TONE = { low: 'bad', expiring: 'warn', ok: 'good', closed: '' };

/** شريط الاستهلاك: مسلّمة + محجوزة + متاحة = المعتمدة */
export function PoBar({ total, delivered, reserved, height = 10 }) {
  const pct = (v) => `${Math.max(0, Math.min(100, (v / Math.max(1, total)) * 100))}%`;
  return <div className="pobar" style={{ height }} title={`مسلّمة ${liters(delivered)} · محجوزة ${liters(reserved)} · متاحة ${liters(total - delivered - reserved)}`}>
    <span className="d" style={{ width: pct(delivered) }} /><span className="r" style={{ width: pct(reserved) }} /></div>;
}
const Legend = () => <div className="tiny muted row" style={{ gap: 12 }}><span><i className="lg d" /> مسلّمة</span><span><i className="lg r" /> محجوزة لطلبات مفتوحة</span><span><i className="lg a" /> متاحة</span></div>;

export function PurchaseOrders() {
  const me = useMe();
  const [f, setF] = useState({});
  const r = useApi('/purchase-orders?' + qsOf(f), [qsOf(f)]);
  const [create, setCreate] = useState(false);
  const s = r.data?.stats;
  return (
    <>
      <Title>أوامر الشراء المفتوحة</Title>
      <div className="row mb no-print">{s && <StatBar icon={FileStack} items={[['أوامر الشراء', s.count], ['سارية', s.active], ['قاربت على النفاد', s.low], ['المعتمد الساري', liters(s.total_ml) + ' لتر'], ['المتاح للطلبات', liters(s.available_ml) + ' لتر']]} />}<div className="grow" />
        {can(me, 'order.create') && !me.scope_branch_id && !me.scope_project_id && <button className="btn outline" onClick={() => setCreate(true)}><Plus size={16} /> أمر شراء جديد</button>}</div>
      <FilterCard value={f} onApply={setF} fields={[
        { key: 'state', label: 'الحالة', type: 'select', placeholder: 'كل الحالات', options: [['active', 'ساري'], ['low', 'قارب على النفاد'], ['exhausted', 'مستنفد'], ['expired', 'منتهي الصلاحية'], ['closed', 'مغلق']] },
        { key: 'product', label: 'نوع الوقود', type: 'select', placeholder: 'كل الأنواع', options: Object.entries(PRODUCTS) },
        { key: 'q', label: 'بحث', placeholder: 'رقم أمر الشراء أو الوصف أو المورد' }]} />
      <div className="row toolbar no-print"><Legend /><div className="grow" /><a className="btn outline-good" href={`/api/purchase-orders?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> اكسيل</a><button className="btn outline" onClick={() => print()}><Printer size={16} /> طباعة</button></div>
      {!r.data ? <Spinner /> : <DataTable rows={r.data.rows} empty="لا توجد أوامر شراء" columns={[
        { key: 'po_ref', label: 'أمر الشراء', render: (p) => <a href={'/purchase-orders/' + p.id} onClick={(e) => { e.preventDefault(); navigate('/purchase-orders/' + p.id); }}><b className="num">{p.po_ref}</b><div className="tiny muted">{p.title || p.number}</div></a> },
        { key: 'product_ar', label: 'الوقود' }, { key: 'total_ml', label: 'المعتمدة', num: true, render: (p) => liters(p.total_ml) },
        { key: 'delivered_ml', label: 'المسلّمة', num: true, render: (p) => liters(p.delivered_ml) }, { key: 'reserved_ml', label: 'المحجوزة', num: true, render: (p) => liters(p.reserved_ml) },
        { key: 'available_ml', label: 'المتاحة', num: true, render: (p) => <b style={{ color: p.level === 'low' ? 'var(--bad)' : 'var(--good)' }}>{liters(p.available_ml)}</b> },
        { key: 'bar', label: 'الاستهلاك', render: (p) => <div style={{ minWidth: 150 }}><PoBar total={p.total_ml} delivered={p.delivered_ml} reserved={p.reserved_ml} /><div className="tiny muted">{p.used_pct}٪ مستخدم</div></div> },
        { key: 'valid_to', label: 'صالح حتى', render: (p) => <span className="num small">{p.valid_to}</span> },
        { key: 'state', label: 'الحالة', render: (p) => <><Chip tone={p.state === 'active' ? LEVEL_TONE[p.level] : ''}>{p.state === 'active' && p.level !== 'ok' ? p.level_ar : p.state_ar}</Chip></> }]}
        actions={(p) => <button className="btn ghost sm icon-btn" title="التفاصيل" onClick={() => navigate('/purchase-orders/' + p.id)}><Eye size={16} /></button>} />}
      {create && <PoModal onClose={() => setCreate(false)} onDone={(x) => { setCreate(false); navigate('/purchase-orders/' + x.id); }} />}
    </>
  );
}

function AllocRows({ projects, rows, setRows }) {
  return <div className="stack" style={{ gap: 6 }}>
    {rows.map((a, i) => <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
      <select className="input" value={a.project_id} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, project_id: e.target.value } : x)))}><option value="">اختر المشروع…</option>{projects.map((p) => <option key={p.id} value={p.id} disabled={rows.some((x, j) => j !== i && x.project_id === p.id)}>{p.code} {p.name}</option>)}</select>
      <input className="input" type="number" placeholder="الحصة باللتر" style={{ maxWidth: 160 }} value={a.liters} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, liters: e.target.value } : x)))} />
      <button type="button" className="btn ghost sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={15} /></button></div>)}
    <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setRows([...rows, { project_id: '', liters: '' }])}><Plus size={14} /> حصة مشروع</button>
  </div>;
}

function PoModal({ onClose, onDone }) {
  const org = useApi('/org').data;
  const [rows, setRows] = useState([{ project_id: '', liters: '' }]);
  const [total, setTotal] = useState('');
  const allocated = rows.reduce((a, r) => a + Number(r.liters || 0), 0);
  const submit = async (e) => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); b.allocations = rows.filter((r) => r.project_id && Number(r.liters) > 0);
    try { onDone(await api('/purchase-orders', { method: 'POST', body: b })); toast('أُصدر أمر الشراء'); } catch (err) { fail(err); }
  };
  return <Modal title="أمر شراء مفتوح" wide onClose={onClose}><form className="stack" onSubmit={submit}>
    <div className="grid g3">
      <Field label="رقم أمر الشراء لديكم"><input name="po_ref" className="input" required placeholder="PO-2026-0501" /></Field>
      <Field label="الوصف"><input name="title" className="input" placeholder="توريد ديزل الربع الأول" /></Field>
      <Field label="المورد"><input name="supplier" className="input" defaultValue="أرامكو السعودية" /></Field>
      <Field label="نوع الوقود"><select name="product" className="input">{Object.entries(PRODUCTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="الكمية المعتمدة (لتر)"><input name="total_liters" type="number" className="input" required value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
      <Field label="سعر اللتر (اختياري)"><input name="price_per_liter" type="number" step="0.01" className="input" /></Field>
      <Field label="صالح من"><input name="valid_from" type="date" className="input" defaultValue={today()} /></Field>
      <Field label="صالح حتى"><input name="valid_to" type="date" className="input" required min={today()} defaultValue={today(90)} /></Field>
      <Field label="نبّهني عند بقاء (٪)" hint="ينبه المشتريات قبل النفاد"><input name="alert_pct" type="number" min="5" max="50" className="input" defaultValue={20} /></Field>
    </div>
    <h4>توزيع الأمر على المشاريع</h4>
    <AllocRows projects={org?.projects || []} rows={rows} setRows={setRows} />
    <div className="small muted">الموزع <b className="num">{n(allocated)}</b> من <b className="num">{n(Number(total || 0))}</b> لتر · غير الموزع <b className="num">{n(Number(total || 0) - allocated)}</b> لتر يسحب منه أي مشروع بلا حصة.</div>
    {Number(total) && allocated > Number(total) ? <Alert tone="bad">مجموع الحصص أكبر من كمية الأمر.</Alert> : null}
    <button className="btn primary">إصدار أمر الشراء</button></form></Modal>;
}

export function PurchaseOrderPage({ id }) {
  const me = useMe();
  const r = useApi('/purchase-orders/' + id);
  const org = useApi('/org').data;
  const [edit, setEdit] = useState(null);
  const d = r.data;
  if (r.error) return <Empty>{r.error.message}</Empty>;
  if (!d) return <Spinner />;
  const manage = can(me, 'order.create') && !me.scope_branch_id && !me.scope_project_id && d.state !== 'closed';
  const saveAlloc = async () => { try { await api(`/purchase-orders/${id}/allocations`, { method: 'PUT', body: { allocations: edit.filter((x) => x.project_id && Number(x.liters) > 0) } }); toast('حُدّث التوزيع'); setEdit(null); r.reload(); } catch (e) { fail(e); } };
  const close = async () => { const reason = prompt('سبب إغلاق أمر الشراء'); if (!reason) return; try { await api(`/purchase-orders/${id}/close`, { method: 'POST', body: { reason } }); toast('أُغلق الأمر'); r.reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub={`${d.number} · ${d.supplier || ''} · ${d.product_ar} · صالح ${d.valid_from || ''} ← ${d.valid_to}`}>أمر الشراء {d.po_ref}</Title>
      <div className="row mb no-print"><Chip tone={d.state === 'active' ? LEVEL_TONE[d.level] : ''}>{d.state === 'active' && d.level !== 'ok' ? d.level_ar : d.state_ar}</Chip><span className="small muted">{d.title}</span><div className="grow" />
        <a className="btn outline-good sm" href={`/api/purchase-orders/${id}?format=xlsx&token=${auth.token}`}><FileSpreadsheet size={15} /> اكسيل</a><button className="btn outline sm" onClick={() => print()}><Printer size={15} /> طباعة</button>
        {manage && <button className="btn sm" onClick={close}><Lock size={15} /> إغلاق الأمر</button>}</div>
      {d.level === 'low' && d.state === 'active' && <div className="mb"><Alert tone="bad"><AlertTriangle size={15} /> بقي {liters(d.available_ml)} لتر فقط ({100 - d.used_pct}٪). جهّز أمر شراء جديدًا قبل أن يتوقف التوريد.</Alert></div>}
      <div className="po-hero card">
        {[['المعتمدة', d.total_ml, ''], ['المسلّمة', d.delivered_ml, 'd'], ['المحجوزة', d.reserved_ml, 'r'], ['المتاحة للطلبات الجديدة', d.available_ml, 'a']].map(([l, v, k]) => (
          <div key={l} className={'po-num ' + k}><div className="small muted">{l}</div><b className="num">{liters(v)}</b><span className="small muted"> لتر</span></div>))}
        <div style={{ gridColumn: '1 / -1' }}><PoBar total={d.total_ml} delivered={d.delivered_ml} reserved={d.reserved_ml} height={14} /><div className="row mt" style={{ marginTop: 6 }}><Legend /><div className="grow" /><span className="small">{d.used_pct}٪ مستخدم</span></div></div>
      </div>
      <Card className="mt" title="المشاريع" flush actions={manage && !edit && <button className="btn sm" onClick={() => setEdit(d.projects.filter((p) => p.allocated_ml != null).map((p) => ({ project_id: p.project_id, liters: p.allocated_ml / 1000 })))}><Pencil size={14} /> توزيع الحصص</button>}>
        {edit ? <div className="stack" style={{ padding: 16 }}><AllocRows projects={org?.projects || []} rows={edit} setRows={setEdit} />
          <div className="small muted">لا يمكن خفض حصة مشروع تحت ما سلّمه وحجزه فعلًا.</div><div className="row"><div className="grow" /><button className="btn" onClick={() => setEdit(null)}>إلغاء</button><button className="btn primary" onClick={saveAlloc}>حفظ التوزيع</button></div></div>
          : <div className="tscroll"><table className="t"><thead><tr><th>المشروع</th><th>الحصة</th><th>المسلّمة</th><th>المحجوزة</th><th>المتاحة</th><th style={{ minWidth: 160 }}>الاستهلاك</th><th>الشحنات</th></tr></thead>
            <tbody>{d.projects.map((p) => <tr key={p.project_id || 'x'}><td><b>{p.code}</b> <span className="small muted">{p.name}</span>{p.from_pool && <div className="tiny muted">يسحب من غير الموزع</div>}</td>
              <td className="num">{p.allocated_ml == null ? '—' : liters(p.allocated_ml)}</td><td className="num">{liters(p.delivered_ml)}</td><td className="num">{liters(p.reserved_ml)}</td>
              <td className="num"><b>{p.available_ml == null ? '—' : liters(p.available_ml)}</b></td><td>{p.allocated_ml ? <PoBar total={p.allocated_ml} delivered={p.delivered_ml} reserved={p.reserved_ml} /> : null}</td><td className="num">{p.shipments}</td></tr>)}
              {!me.scope_branch_id && !me.scope_project_id && <tr><td className="muted">غير موزع</td><td className="num">{liters(d.pool_ml)}</td><td colSpan={2} /><td className="num"><b>{liters(d.pool_available_ml)}</b></td><td colSpan={2} /></tr>}</tbody></table></div>}
      </Card>
      <Card className="mt" title={`الشحنات المسجلة على الأمر (${d.shipments.length})`} flush>{d.shipments.length ? <div className="tscroll"><table className="t">
        <thead><tr><th>الطلب / الرحلة</th><th>التاريخ</th><th>المشروع</th><th>الناقل</th><th>المطلوبة</th><th>المسلّمة</th><th>الحالة</th></tr></thead>
        <tbody>{d.shipments.map((x) => <tr key={x.trip_id} className="click" onClick={() => navigate('/trips/' + x.trip_id)}><td className="num"><b>{x.order_number}</b><div className="tiny muted">{x.trip_number}</div></td><td className="small">{dOnly(x.created_at)}</td>
          <td>{x.project_code}</td><td className="small">{x.carrier_name}</td><td className="num">{liters(x.requested_ml)}</td><td className="num">{x.delivered_ml == null ? <Chip tone="warn">محجوزة</Chip> : liters(x.delivered_ml)}</td><td className="small">{x.delivered_at ? 'مسلّمة ' + dOnly(x.delivered_at) : 'قيد التنفيذ'}</td></tr>)}</tbody></table></div> : <Empty>لا شحنات بعد</Empty>}</Card>
    </>
  );
}

/** اختيار أمر الشراء في نموذج الطلب: يعرض المتاح للمشروع */
export function PoPicker({ product, projectId, date, qty, value, onChange }) {
  const r = useApi(projectId ? `/purchase-orders/options?${new URLSearchParams({ product, project_id: projectId, date })}` : null, [product, projectId, date]);
  const opts = r.data || [];
  useEffect(() => { if (r.data && value && !opts.some((o) => o.id === value)) onChange(''); if (r.data && !value && opts.length === 1) onChange(opts[0].id); }, [r.data]);
  if (!projectId || !r.data) return null;
  const sel = opts.find((o) => o.id === value);
  return <Field label="أمر الشراء" hint={sel ? `المتاح لهذا المشروع ${liters(sel.available_ml)} لتر${sel.from_pool ? ' (من غير الموزع)' : ''}` : opts.length ? 'اختياري — يُخصم الطلب من الأمر' : 'لا يوجد أمر شراء ساري لهذا الوقود والمشروع'}>
    <select className="input" value={value || ''} onChange={(e) => onChange(e.target.value)}><option value="">بدون أمر شراء</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.po_ref} — متاح {liters(o.available_ml)} لتر</option>)}</select>
    {sel && Number(qty) * 1000 > sel.available_ml && <div className="tiny" style={{ color: 'var(--bad)', marginTop: 4 }}>الكمية أكبر من المتاح على الأمر</div>}
  </Field>;
}
