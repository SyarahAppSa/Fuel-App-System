import React, { useState } from 'react';
import { Truck, Plus, FileSpreadsheet, Printer, Settings2, Eye, CheckCircle2, AlertTriangle, Clock, Fuel, Undo2, ShieldCheck, XCircle, Gauge } from 'lucide-react';
import { api, useApi, navigate, liters, n, dt, dOnly, fail, toast, auth } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { StatBar, FilterCard, DataTable } from './Lists.jsx';

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
const TONE = { open: 'info', closed_ok: 'good', closed_review: 'bad', approved: 'warn', cancelled: '' };
const go = (to) => (e) => { e?.preventDefault?.(); navigate(to); };

/* ------------------------------------------------------------------ */
/* لوحة متابعة رحلات التوزيع                                            */
/* ------------------------------------------------------------------ */
export function DistributionBoard() {
  const me = useMe();
  const org = useApi('/org').data;
  const [f, setF] = useState({});
  const r = useApi('/distribution?' + qsOf(f), [qsOf(f)]);
  const [modal, setModal] = useState(null);
  if (!r.data) return <Spinner />;
  const { stats: s, settings, by_project, open_trips, rows, bowsers } = r.data;
  const manage = can(me, 'inventory.manage');
  return (
    <>
      <Title sub={`صهريج الشركة: تحميل من المستودع ← صرف على المعدات ← مرتجع ← مطابقة. نسبة السماح بالفرق ${settings.tolerance_pct}٪ — الفرق يخص الرحلات المغلقة فقط`}>رحلات توزيع الوقود</Title>
      <div className="row mb no-print"><StatBar icon={Truck} items={[['عدد الرحلات', s.trips], ['مفتوحة', s.open], ['تحتاج مراجعة', s.review], ['المحمل', liters(s.loaded_ml) + ' لتر'], ['المزود', liters(s.dispensed_ml) + ' لتر'], ['المرتجع', liters(s.returned_ml) + ' لتر'], ['الفرق', `${liters(s.variance_ml)} لتر (${s.variance_pct}٪)`]]} />
        <div className="grow" />
        {manage && <button className="btn outline" onClick={() => setModal('open')}><Plus size={16} /> فتح رحلة (تحميل)</button>}
        <button className="btn outline" onClick={() => navigate('/distribution/quotas')}><Gauge size={16} /> حصص الاستهلاك الشهرية</button>
        {can(me, 'org.manage') && <button className="btn ghost" title="الإعدادات" onClick={() => setModal('settings')}><Settings2 size={16} /></button>}</div>
      {s.overdue > 0 && <div className="mb"><Alert tone="warn"><Clock size={15} /> {s.overdue} رحلة مفتوحة منذ أكثر من 12 ساعة.</Alert></div>}

      <div className="grid g-main">
        <Card title="الرحلات المفتوحة الآن (في الميدان)" flush>{open_trips.length ? <table className="t"><thead><tr><th>الرحلة</th><th>الصهريج / السائق</th><th>المشروع</th><th>المحمل</th><th>المزود</th><th>بالصهريج</th><th>منذ</th></tr></thead>
          <tbody>{open_trips.map((t) => <tr key={t.id} className="click" onClick={() => navigate('/distribution/' + t.id)}><td className="num"><b>{t.number}</b></td><td className="small">{t.bowser_code} · {t.driver_name}</td><td>{t.project_code || '—'}</td>
            <td className="num">{liters(t.loaded_ml)}</td><td className="num">{liters(t.dispensed_ml)} <span className="tiny muted">({t.fuelings})</span></td><td className="num"><b>{liters(t.remaining_ml)}</b></td>
            <td className="small" style={{ color: t.overdue ? 'var(--bad)' : undefined }}>{t.open_hours} س</td></tr>)}</tbody></table> : <Empty>لا رحلات في الميدان</Empty>}</Card>
        <Card title="الصهاريج" actions={can(me, 'org.manage') && <button className="btn sm" onClick={() => setModal('bowser')}><Plus size={14} /> صهريج</button>}>
          {bowsers.length ? bowsers.map((b) => <div key={b.id} className="row mb" style={{ marginBottom: 8 }}><Truck size={16} color="var(--brand)" /><span className="grow"><b>{b.code}</b> <span className="small muted">{b.plate} · سعة {liters(b.capacity_ml)}</span></span>
            {b.open_trip ? <Chip tone="info">{b.open_trip.number} · {liters(b.book_ml)} لتر</Chip> : <Chip tone="good">في المستودع</Chip>}</div>) : <Empty>أضف صهريج الشركة أولًا</Empty>}
        </Card>
      </div>

      <Card className="mt" title="ملخص حسب المشروع" flush>{by_project.length ? <div className="tscroll"><table className="t"><thead><tr><th>المشروع</th><th>عدد الرحلات</th><th>المحمل</th><th>المزود</th><th>المرتجع</th><th>الفرق</th><th>نسبة الفرق</th><th>الحالة</th></tr></thead>
        <tbody>{by_project.map((p) => <tr key={p.code}><td><b>{p.code}</b> <span className="small muted">{p.name}</span></td><td className="num">{p.trips}</td><td className="num">{liters(p.loaded_ml)}</td><td className="num">{liters(p.dispensed_ml)}</td><td className="num">{liters(p.returned_ml)}</td>
          <td className="num">{liters(p.variance_ml)}</td><td className="num">{p.variance_pct == null ? '—' : p.variance_pct + '٪'}</td><td><Chip tone={p.review ? 'bad' : 'good'}>{p.state}</Chip></td></tr>)}
          <tr style={{ fontWeight: 700 }}><td>الإجمالي</td><td className="num">{s.trips}</td><td className="num">{liters(s.loaded_ml)}</td><td className="num">{liters(s.dispensed_ml)}</td><td className="num">{liters(s.returned_ml)}</td><td className="num">{liters(s.variance_ml)}</td><td className="num">{s.variance_pct}٪</td><td /></tr></tbody></table></div> : <Empty />}</Card>

      <h3 className="mt" style={{ marginBottom: 10 }}>سجل الرحلات</h3>
      <FilterCard value={f} onApply={setF} fields={[
        { key: 'status', label: 'الحالة', type: 'select', placeholder: 'كل الحالات', options: [['open', 'مفتوحة'], ['closed_ok', 'مغلقة - مطابقة'], ['review', 'تحتاج مراجعة'], ['approved', 'معتمدة بعد المراجعة'], ['cancelled', 'ملغاة']] },
        { key: 'project_id', label: 'المشروع', type: 'select', placeholder: 'كل المشاريع', options: (org?.projects || []).map((p) => [p.id, `${p.code} ${p.name}`]) },
        { key: 'from', label: 'من', type: 'date' }, { key: 'to', label: 'إلى', type: 'date' }]} />
      <div className="row toolbar no-print"><div className="grow" /><a className="btn outline-good" href={`/api/distribution?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> اكسيل</a><button className="btn outline" onClick={() => print()}><Printer size={16} /> طباعة</button></div>
      <DataTable rows={rows} empty="لا توجد رحلات" columns={[
        { key: 'number', label: 'رقم الرحلة', render: (t) => <a href={'/distribution/' + t.id} onClick={go('/distribution/' + t.id)}><b className="num">{t.number}</b></a> },
        { key: 'bowser_code', label: 'الصهريج' }, { key: 'driver_name', label: 'السائق' }, { key: 'project_code', label: 'المشروع' },
        { key: 'loaded_ml', label: 'المحملة', num: true, render: (t) => liters(t.loaded_ml) }, { key: 'out_at', label: 'الخروج', render: (t) => <span className="small">{dt(t.out_at)}</span> },
        { key: 'return_at', label: 'العودة', render: (t) => <span className="small">{t.return_at ? dt(t.return_at) : '—'}</span> }, { key: 'returned_ml', label: 'المرتجعة', num: true, render: (t) => (t.returned_ml == null ? '—' : liters(t.returned_ml)) },
        { key: 'dispensed_ml', label: 'المزودة', num: true, render: (t) => liters(t.dispensed_ml) }, { key: 'fuelings', label: 'المعدات', num: true },
        { key: 'variance_ml', label: 'الفرق', num: true, render: (t) => (t.variance_ml == null ? '—' : <b style={{ color: t.status === 'closed_review' ? 'var(--bad)' : undefined }}>{liters(t.variance_ml)} <span className="tiny">({t.variance_pct}٪)</span></b>) },
        { key: 'status', label: 'الحالة', render: (t) => <Chip tone={TONE[t.status]}>{t.status_ar}</Chip> }]}
        actions={(t) => <button className="btn ghost sm icon-btn" title="التفاصيل" onClick={() => navigate('/distribution/' + t.id)}><Eye size={16} /></button>} />

      {modal === 'open' && <OpenTripModal bowsers={bowsers} onClose={() => setModal(null)} onDone={(x) => { setModal(null); navigate('/distribution/' + x.id); }} />}
      {modal === 'settings' && <Modal title="إعدادات رحلات التوزيع" onClose={() => setModal(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); try { await api('/distribution/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('حُفظت الإعدادات'); setModal(null); r.reload(); } catch (err) { fail(err); } }}>
        <div className="grid g2"><Field label="نسبة السماح بالفرق (٪)" hint="الرحلة ضمنها تُغلق «مطابقة»"><input name="dist_tolerance_pct" type="number" step="0.1" className="input" defaultValue={settings.tolerance_pct} /></Field>
          <Field label="حد تنبيه الاستهلاك المرتفع" hint="مضاعف المعدل المرجعي للمعدة"><input name="high_consumption_factor" type="number" step="0.05" className="input" defaultValue={settings.high_factor} /></Field></div>
        <Alert tone="info">هذه الإعدادات تحدد ما يُعد فرقًا مقبولًا، فهي لمدير الحساب وحده وليست لمنفذي العمليات.</Alert>
        <button className="btn primary">حفظ</button></form></Modal>}
      {modal === 'bowser' && <Modal title="إضافة صهريج للشركة" onClose={() => setModal(null)}><form className="stack" onSubmit={async (e) => { e.preventDefault(); try { await api('/distribution/bowsers', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('أُضيف الصهريج'); setModal(null); r.reload(); } catch (err) { fail(err); } }}>
        <div className="grid g2"><Field label="الرمز"><input name="code" className="input" required placeholder="T-02" /></Field><Field label="اللوحة"><input name="plate" className="input" /></Field>
          <Field label="السعة (لتر)"><input name="capacity_liters" type="number" className="input" required /></Field><Field label="نوع الوقود"><select name="product" className="input"><option value="diesel">ديزل</option><option value="gasoline91">بنزين 91</option><option value="gasoline95">بنزين 95</option></select></Field>
          <Field label="المستودع الذي يتبعه"><select name="site_id" className="input" required>{org?.sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field></div>
        <button className="btn primary">إضافة</button></form></Modal>}
    </>
  );
}

function OpenTripModal({ bowsers, onClose, onDone }) {
  const me = useMe();
  const org = useApi('/org').data;
  const free = bowsers.filter((b) => !b.open_trip);
  const [bw, setBw] = useState(free[0]?.id || '');
  const b = bowsers.find((x) => x.id === bw);
  const depots = (org?.tanks || []).filter((t) => !t.mobile && (!b || t.product === b.product));
  const drivers = (org?.users || []).filter((u) => u.role === 'fuel_supervisor' && u.id !== me.user.id);
  const submit = async (e) => { e.preventDefault(); try { const x = await api('/distribution', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(`فُتحت الرحلة ${x.number} وحُوّلت الكمية للصهريج`); onDone(x); } catch (err) { fail(err); } };
  return <Modal title="فتح رحلة توزيع (تحميل الصهريج)" onClose={onClose}><form className="stack" onSubmit={submit}>
    {!free.length && <Alert tone="warn">كل الصهاريج في رحلات مفتوحة.</Alert>}
    <div className="grid g2">
      <Field label="الصهريج"><select name="bowser_id" className="input" value={bw} onChange={(e) => setBw(e.target.value)} required>{free.map((x) => <option key={x.id} value={x.id}>{x.code} — سعة {liters(x.capacity_ml)} لتر</option>)}</select></Field>
      <Field label="التحميل من خزان المستودع"><select name="source_tank_id" className="input" required>{depots.map((t) => <option key={t.id} value={t.id}>{t.code} — متاح {liters(t.book_ml)} لتر</option>)}</select></Field>
      <Field label="السائق" hint="من يحمّل لا يكون السائق"><select name="driver_user_id" className="input" required><option value="">اختر…</option>{drivers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
      <Field label="المشروع"><select name="project_id" className="input"><option value="">—</option>{org?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select></Field>
      <Field label="الكمية المحملة (لتر)"><input name="loaded_liters" type="number" className="input" required max={b ? b.capacity_ml / 1000 : undefined} /></Field>
    </div>
    <Alert tone="info">يُخصم المحمل من خزان المستودع ويُضاف للصهريج. يسجل السائق الصرف على كل معدة من شاشة «التزويد» باختيار الصهريج مصدرًا.</Alert>
    <button className="btn primary" disabled={!free.length}>فتح الرحلة</button></form></Modal>;
}

/* ------------------------------------------------------------------ */
/* تفاصيل الرحلة والمطابقة والإقفال والاعتماد                              */
/* ------------------------------------------------------------------ */
export function DistributionTrip({ id }) {
  const r = useApi('/distribution/' + id);
  const [modal, setModal] = useState(null);
  if (r.error) return <Empty>{r.error.message}</Empty>;
  if (!r.data) return <Spinner />;
  const d = r.data;
  const post = (path, msg) => async (e) => { e.preventDefault(); try { const x = await api(path, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(x.status_ar ? `${msg}: ${x.status_ar}` : msg); setModal(null); r.reload(); } catch (err) { fail(err); } };
  const recon = [['المحملة', d.loaded_ml, ''], ['إجمالي المزود', d.dispensed_ml, 'd'], ['المرتجع للمستودع', d.returned_ml, 'a'], ['الفرق', d.variance_ml, d.status === 'closed_review' ? 'bad' : 'r']];
  return (
    <>
      <Title sub={`${d.bowser_code} ${d.bowser_plate || ''} · ${d.driver_name || '—'} · ${d.project_code || 'بلا مشروع'} · ${d.product_ar}`}>رحلة التوزيع {d.number}</Title>
      <div className="row mb no-print"><Chip tone={TONE[d.status]}>{d.status_ar}</Chip>{d.overdue && <Chip tone="warn">مفتوحة منذ {d.open_hours} ساعة</Chip>}<div className="grow" />
        <a className="btn outline sm" href={`/api/distribution/${id}/form?token=${auth.token}`} target="_blank" rel="noreferrer"><Printer size={15} /> نموذج الصرف للتوقيع</a>
        {d.can.dispense && <button className="btn sm" onClick={() => navigate('/fuel')}><Fuel size={15} /> تسجيل صرف على معدة</button>}
        {d.can.close && <button className="btn primary sm" onClick={() => setModal('return')}><Undo2 size={15} /> العودة والإقفال</button>}
        {d.can.approve && <button className="btn primary sm" onClick={() => setModal('approve')}><ShieldCheck size={15} /> اعتماد الفرق</button>}
        {d.can.cancel && <button className="btn sm" onClick={() => setModal('cancel')}><XCircle size={15} /> إلغاء</button>}</div>
      {d.status === 'closed_review' && <div className="mb"><Alert tone="bad"><AlertTriangle size={15} /> الفرق {liters(d.variance_ml)} لتر ({d.variance_pct}٪) يتجاوز نسبة السماح {d.settings.tolerance_pct}٪ — يعتمده مشرف لم يحمّل ولم يستلم ولم يصرف، مع ذكر السبب.</Alert></div>}
      {d.approve_reason && <div className="mb"><Alert tone="info">اعتُمد الفرق: {d.approve_reason} — {d.approved_by_name} · {dt(d.approved_at)}</Alert></div>}
      <div className="po-hero card">
        {recon.map(([l, v, k]) => <div key={l} className={'po-num ' + k}><div className="small muted">{l}</div><b className="num">{v == null ? '—' : liters(v)}</b><span className="small muted"> لتر</span></div>)}
        <div style={{ gridColumn: '1 / -1' }} className="small muted">{d.status === 'open' ? <>بالصهريج الآن <b className="num">{liters(d.remaining_ml)}</b> لتر · المعادلة عند الإقفال: المحمل = المزود + المرتجع + الفرق</>
          : <>المعادلة: {liters(d.loaded_ml)} = {liters(d.dispensed_ml)} + {liters(d.returned_ml)} + {liters(d.variance_ml)} · نسبة الفرق <b>{d.variance_pct}٪</b></>}</div>
      </div>
      <div className="grid g4 mt">
        {[['التحميل من', d.source_code], ['وقت الخروج', dt(d.out_at)], ['وقت العودة', d.return_at ? dt(d.return_at) : '—'], ['فتحها / أقفلها', `${d.opened_by_name || '—'} / ${d.closed_by_name || '—'}`]].map(([l, v]) => <div key={l} className="card" style={{ padding: 12 }}><div className="tiny muted">{l}</div><b className="small">{v}</b></div>)}
      </div>
      <Card className="mt" flush title={`كشف الصرف على المعدات (${d.lines.length})${d.alerts ? ` · ${d.alerts} تنبيه` : ''}`}>{d.lines.length ? <div className="tscroll"><table className="t">
        <thead><tr><th>#</th><th>وقت التزويد</th><th>المعدة</th><th>المشروع</th><th>العداد</th><th>الكمية</th><th>معدل الاستهلاك</th><th>المستلم</th><th>التنبيه</th></tr></thead>
        <tbody>{d.lines.map((x, i) => <tr key={x.id}><td className="num muted">{i + 1}</td><td className="small">{dt(x.at)}</td><td><a href={'/assets/' + x.asset_id} onClick={go('/assets/' + x.asset_id)}><b>{x.asset_code}</b></a><div className="tiny muted">{x.asset_name}</div></td><td>{x.project_code}</td>
          <td className="num small">{x.meter_value ?? '—'}{x.prev_meter != null && <div className="tiny muted">السابقة {x.prev_meter}</div>}</td><td className="num"><b>{liters(x.quantity_ml)}</b></td>
          <td className="num small">{x.rate ?? '—'}{x.ref_rate && <div className="tiny muted">المرجعي {x.ref_rate}</div>}</td><td className="small">{x.receiver_name || '—'}{x.receiver_staff_no && <div className="tiny muted">{x.receiver_staff_no}</div>}</td>
          <td>{x.ok ? <Chip tone="good">سليم</Chip> : x.alerts.map((a) => <div key={a}><Chip tone={a.includes('مشروع') || a.includes('مستلم') ? 'warn' : 'bad'}>{a}</Chip></div>)}</td></tr>)}</tbody></table></div> : <Empty>{d.status === 'open' ? 'لم يُسجل صرف بعد — يسجله السائق من شاشة «التزويد» باختيار الصهريج' : 'لا يوجد صرف'}</Empty>}</Card>

      {modal === 'return' && <Modal title={`العودة وإقفال ${d.number}`} onClose={() => setModal(null)}><form className="stack" onSubmit={post(`/distribution/${id}/return`, 'أُقفلت الرحلة')}>
        <div className="small">المحمل {liters(d.loaded_ml)} · المزود {liters(d.dispensed_ml)} · المتوقع بالصهريج <b>{liters(d.remaining_ml)}</b> لتر</div>
        <Field label="الكمية المرتجعة للمستودع (لتر)" hint="اقرأ عداد الصهريج أو مقياس الخزان"><input name="returned_liters" type="number" step="0.1" className="input" required autoFocus /></Field>
        <Field label="ملاحظات"><input name="note" className="input" /></Field>
        <Alert tone="info">يُحتسب الفرق تلقائيًا. ضمن نسبة السماح ({d.settings.tolerance_pct}٪) تُغلق «مطابقة»، وإلا تحتاج اعتماد مشرف.</Alert>
        <button className="btn primary">إقفال الرحلة</button></form></Modal>}
      {modal === 'approve' && <Modal title={`اعتماد فرق ${d.number}`} onClose={() => setModal(null)}><form className="stack" onSubmit={post(`/distribution/${id}/approve`, 'اعتُمد الفرق')}>
        <div className="small">الفرق {liters(d.variance_ml)} لتر ({d.variance_pct}٪)</div>
        <Field label="سبب الفرق وقرار الاعتماد"><textarea name="reason" className="input" rows={3} required minLength={5} /></Field>
        <button className="btn primary">اعتماد</button></form></Modal>}
      {modal === 'cancel' && <Modal title={`إلغاء ${d.number}`} onClose={() => setModal(null)}><form className="stack" onSubmit={post(`/distribution/${id}/cancel`, 'أُلغيت الرحلة')}>
        <Field label="السبب"><input name="reason" className="input" required /></Field><Alert tone="info">يُعاد المحمل كاملًا لخزان المستودع.</Alert>
        <button className="btn primary">إلغاء الرحلة</button></form></Modal>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* حصص الاستهلاك الشهرية                                                */
/* ------------------------------------------------------------------ */
const STATE_TONE = { 'تجاوز الحصة': 'bad', 'تجاوز حد التزويد': 'bad', 'قريبة من الحصة': 'warn', 'ضمن الحصة': 'good', 'بلا حصة': '' };
export function MonthlyQuotas() {
  const [m, setM] = useState(new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 7));
  const r = useApi('/distribution/quotas?month=' + m, [m]);
  if (!r.data) return <Spinner />;
  const { stats: s, rows } = r.data;
  return (
    <>
      <Title sub="الحصة الشهرية والحد الأعلى لكل تزويد تُضبط من «المعدات والاستهلاك ← حدود التعبئة»، والمسحوبات من كل عمليات التزويد">حصص الاستهلاك الشهرية</Title>
      <div className="row mb no-print"><StatBar icon={Gauge} items={[['تجاوزت الحصة', s.over], ['قريبة من الحصة', s.near], ['تجاوزت حد التزويد', s.over_fill], ['المسحوب', liters(s.drawn_ml) + ' لتر'], ['الحصص', liters(s.quota_ml) + ' لتر']]} /><div className="grow" />
        <Field label="الشهر"><input type="month" className="input" value={m} onChange={(e) => setM(e.target.value)} /></Field></div>
      <div className="row toolbar no-print"><div className="grow" /><a className="btn outline-good" href={`/api/distribution/quotas?month=${m}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={16} /> اكسيل</a><button className="btn outline" onClick={() => print()}><Printer size={16} /> طباعة</button></div>
      <DataTable rows={rows} columns={[
        { key: 'code', label: 'كود المعدة', render: (a) => <a href={'/assets/' + a.id} onClick={go('/assets/' + a.id)}><b>{a.code}</b></a> }, { key: 'name', label: 'اسم المعدة' }, { key: 'project_code', label: 'المشروع الحالي' },
        { key: 'drawn_ml', label: 'المسحوب', num: true, render: (a) => liters(a.drawn_ml) }, { key: 'monthly_limit_ml', label: 'الحصة الشهرية', num: true, render: (a) => (a.monthly_limit_ml ? liters(a.monthly_limit_ml) : '—') },
        { key: 'remaining_ml', label: 'المتبقي', num: true, render: (a) => (a.remaining_ml == null ? '—' : <b style={{ color: a.remaining_ml < 0 ? 'var(--bad)' : undefined }}>{liters(a.remaining_ml)}</b>) },
        { key: 'use_pct', label: 'الاستخدام', render: (a) => (a.use_pct == null ? '—' : <div style={{ minWidth: 110 }}><div className="pobar" style={{ height: 8 }}><span className="d" style={{ width: Math.min(100, a.use_pct) + '%', background: a.use_pct > 100 ? 'var(--bad)' : a.use_pct >= 90 ? 'var(--warn)' : 'var(--brand)' }} /></div><span className="tiny">{a.use_pct}٪</span></div>) },
        { key: 'fills', label: 'عدد التزويدات', num: true }, { key: 'max_fill_ml', label: 'أكبر تزويد', num: true, render: (a) => liters(a.max_fill_ml) }, { key: 'per_tx_limit_ml', label: 'الحد الأعلى للتزويد', num: true, render: (a) => (a.per_tx_limit_ml ? liters(a.per_tx_limit_ml) : '—') },
        { key: 'state', label: 'الحالة', render: (a) => <Chip tone={STATE_TONE[a.state]}>{a.state}</Chip> }]} />
    </>
  );
}
