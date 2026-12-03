import React, { useState } from 'react';
import {
  Sun, Moon, AlertTriangle, ChevronLeft, Truck, Fuel, Gauge, Wrench, Repeat, Pause, Play, SkipForward, Plus, Download, CalendarDays, Wallet, CheckCircle2,
  FileText, ShieldCheck, Package, Container, Clock, Link2, Printer, Settings2, Activity, PiggyBank, Receipt,
} from 'lucide-react';
import { api, useApi, navigate, liters, sar, n, dt, dOnly, today, fail, toast, auth, PRODUCTS, TRIP_TONE } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert, Meter, Kpi } from '../ui.jsx';
import { Title, useMe, can, allow } from '../ctx.jsx';
import { ExcelLink, BranchProjectFilter, QrPanel } from './AssetTools.jsx';

const go = (to) => (e) => { e?.preventDefault?.(); navigate(to); };
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { weekday: 'short' });
const dayNum = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { day: 'numeric', month: 'short' });
const LEVEL_TONE = { critical: 'bad', order_now: 'bad', soon: 'warn', ok: 'good' };

/* ------------------------------------------------------------------ */
/* الملخص الصباحي                                                       */
/* ------------------------------------------------------------------ */
export function Briefing() {
  const me = useMe();
  const r = useApi('/briefing');
  if (!r.data) return null;
  const b = r.data;
  const morning = b.greeting === 'صباح الخير';
  return (
    <div className="card brief" style={{ padding: 18 }}>
      <div className="row mb" style={{ marginBottom: 12 }}>
        {morning ? <Sun size={22} color="var(--gold)" /> : <Moon size={22} color="var(--brand)" />}
        <div className="grow"><b style={{ fontSize: 17 }}>{b.greeting}، {me.user.name.split(' ').find((w) => !w.endsWith('.') && !['م', 'د', 'أ'].includes(w)) || me.user.name}</b><div className="tiny muted">ملخص {dOnly(b.date + 'T12:00:00Z')} لدور {me.role_ar}</div></div>
        <Chip tone={b.items.some((i) => i.tone === 'bad') ? 'bad' : b.items.some((i) => i.tone === 'warn') ? 'warn' : 'good'}>{b.items.filter((i) => i.tone !== 'info').length ? `${b.items.filter((i) => i.tone !== 'info').length} بند يحتاج انتباهك` : 'لا شيء عاجل'}</Chip>
      </div>
      <div className="brief-grid">
        {b.items.map((i, k) => (
          <a key={k} href={i.link} onClick={go(i.link)} className={'brief-item ' + i.tone}>
            <span className="dot" /><span className="grow"><b className="small">{i.title}</b>{i.detail && <div className="tiny muted" style={{ marginTop: 2 }}>{i.detail}</div>}</span><ChevronLeft size={16} className="muted" />
          </a>))}
        {!b.items.length && <div className="small muted">كل شيء على ما يرام.</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* توقع نفاد الخزانات والطلب المقترح                                     */
/* ------------------------------------------------------------------ */
export function Forecast() {
  const me = useMe();
  const r = useApi('/forecast');
  if (!r.data) return <Spinner />;
  const rows = r.data;
  return (
    <>
      <Title sub="متى ينفد كل خزان بمعدل صرف آخر 14 يومًا، والكمية المقترحة للطلب بعد احتساب الرحلات القادمة">توقع النفاد والطلب المقترح</Title>
      <div className="row toolbar no-print"><div className="grow" /><ExcelLink path="/export/forecast.xlsx" /></div>
      <div className="grid g4 mb">
        <Kpi icon={AlertTriangle} tone="bad" label="يحتاج طلبًا اليوم" value={rows.filter((t) => ['critical', 'order_now'].includes(t.level)).length} />
        <Kpi icon={Clock} tone="warn" label="خلال أسبوع" value={rows.filter((t) => t.level === 'soon').length} />
        <Kpi icon={Truck} label="لترات في الطريق" value={liters(rows.reduce((a, t) => a + t.incoming_ml, 0))} unit="لتر" />
        <Kpi icon={Container} label="المخزون الدفتري" value={liters(rows.reduce((a, t) => a + t.book_ml, 0))} unit="لتر" />
      </div>
      {!rows.length ? <Empty>لا توجد خزانات</Empty> : <div className="grid g2">{rows.map((t) => (
        <div key={t.id} className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row"><b>{t.code}</b><span className="small muted">{t.site_name} · {t.project_code}</span><div className="grow" /><Chip tone={LEVEL_TONE[t.level]}>{t.level_ar}</Chip></div>
          <div className="row"><b className="num" style={{ fontSize: 22 }}>{liters(t.book_ml)}</b><span className="small muted">/ {liters(t.capacity_ml)} لتر · {t.product_ar}</span></div>
          <Meter value={t.book_ml} max={t.capacity_ml} mark={t.reorder_ml} tone={LEVEL_TONE[t.level] === 'good' ? '' : LEVEL_TONE[t.level]} />
          <div className="grid g3" style={{ gap: 8 }}>
            <div><div className="tiny muted">يكفي حتى</div><b>{t.days_left == null ? 'لا صرف مسجل' : `${t.days_left} يوم`}</b><div className="tiny muted">{t.daily_ml ? `${liters(t.daily_ml)} لتر/يوم` : ''}</div></div>
            <div><div className="tiny muted">في الطريق</div><b className="num">{liters(t.incoming_ml)}</b> <span className="tiny muted">لتر</span><div className="tiny muted">{t.incoming.map((x) => x.number).join('، ')}</div></div>
            <div><div className="tiny muted">اطلب قبل</div><b>{t.order_by ? dOnly(t.order_by + 'T12:00:00Z') : '—'}</b></div>
          </div>
          {t.suggest_ml > 0 && <div className="row" style={{ background: 'var(--surface-2)', borderRadius: 12, padding: 10 }}>
            <Package size={16} color="var(--brand)" /><span className="grow small">الكمية المقترحة <b className="num">{liters(t.suggest_ml)}</b> لتر (حتى 90٪ من السعة)</span>
            {can(me, 'order.create') && <button className="btn sm primary" onClick={() => navigate(`/orders/new?site=${t.site_id}&tank=${t.id}&qty=${t.suggest_ml / 1000}`)}>اطلب الآن</button>}</div>}
        </div>))}</div>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* الطلبات المتكررة                                                     */
/* ------------------------------------------------------------------ */
export function Recurring() {
  const me = useMe();
  const r = useApi('/recurring');
  const org = useApi('/org').data;
  const lk = useApi('/lookups').data;
  const cars = useApi('/carriers').data;
  const [edit, setEdit] = useState(null);
  const act = async (id, a, msg) => { try { await api(`/recurring/${id}/${a}`, { method: 'POST' }); toast(msg); r.reload(); } catch (e) { fail(e); } };
  const save = async (e) => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
    try { await api(edit.id ? '/recurring/' + edit.id : '/recurring', { method: edit.id ? 'PUT' : 'POST', body: b }); toast('حُفظ الطلب المتكرر'); setEdit(null); r.reload(); } catch (err) { fail(err); }
  };
  const [site, setSite] = useState('');
  return (
    <>
      <Title sub="جدول توريد ثابت لكل موقع: يذكّرك قبل الموعد بيومين ويفتح الطلب جاهزًا بنقرة">الطلبات المتكررة</Title>
      {can(me, 'order.create') && <div className="filters"><div className="grow" /><button className="btn primary" onClick={() => { setSite(''); setEdit({}); }}><Plus size={15} /> طلب متكرر</button></div>}
      {!r.data ? <Spinner /> : !r.data.length ? <Empty>لا توجد طلبات متكررة</Empty> : (
        <Card flush><div className="tscroll"><table className="t">
          <thead><tr><th>الموقع</th><th>الكمية</th><th>التكرار</th><th>الموعد القادم</th><th>الناقل المفضل</th><th>آخر طلب</th><th></th></tr></thead>
          <tbody>{r.data.map((x) => (
            <tr key={x.id} style={{ opacity: x.active ? 1 : 0.55 }}>
              <td><b>{x.site_name}</b><div className="tiny muted">{x.mode === 'tank' ? 'خزان ' + x.tank_code : 'تزويد مباشر'} · من {x.loading_point_name}</div></td>
              <td className="num">{liters(x.quantity_ml)} لتر<div className="tiny muted">{x.product_ar}</div></td>
              <td>كل {x.every_days} يوم<div className="tiny muted">{x.window_start}–{x.window_end}</div></td>
              <td>{dOnly(x.next_date + 'T12:00:00Z')} {!x.active ? <Chip>متوقف</Chip> : x.overdue ? <Chip tone="bad">متأخر</Chip> : x.due ? <Chip tone="warn">مستحق</Chip> : null}</td>
              <td className="small">{x.carrier_name || <span className="muted">يُختار عند الطلب</span>}</td>
              <td className="small">{x.last_order_number || '—'}</td>
              <td>{can(me, 'order.create') && <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                {x.active ? <button className="btn sm primary" onClick={() => navigate('/orders/new?recurring=' + x.id)}>اطلب الآن</button> : null}
                {x.active ? <button className="btn sm ghost" title="تخطي هذا الموعد" onClick={() => act(x.id, 'skip', 'تخطي الموعد')}><SkipForward size={14} /></button> : null}
                <button className="btn sm ghost" title={x.active ? 'إيقاف' : 'استئناف'} onClick={() => act(x.id, x.active ? 'pause' : 'resume', x.active ? 'أُوقف' : 'استؤنف')}>{x.active ? <Pause size={14} /> : <Play size={14} />}</button>
                <button className="btn sm ghost" onClick={() => { setSite(x.site_id); setEdit(x); }}><Settings2 size={14} /></button></div>}</td>
            </tr>))}</tbody></table></div></Card>)}
      {edit && <Modal title={edit.id ? 'تعديل الطلب المتكرر' : 'طلب متكرر جديد'} onClose={() => setEdit(null)}><form className="stack" onSubmit={save}>
        <div className="grid g2">
          <Field label="الموقع"><select name="site_id" className="input" required value={site} onChange={(e) => setSite(e.target.value)}><option value="">اختر…</option>{org?.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="طريقة التسليم"><select name="mode" className="input" defaultValue={edit.mode || 'tank'}><option value="tank">إلى خزان الموقع</option><option value="direct">تزويد مباشر</option></select></Field>
          <Field label="الخزان"><select name="tank_id" className="input" defaultValue={edit.tank_id || ''}><option value="">—</option>{org?.tanks.filter((t) => t.site_id === site).map((t) => <option key={t.id} value={t.id}>{t.code} ({liters(t.capacity_ml)} لتر)</option>)}</select></Field>
          <Field label="نقطة التحميل"><select name="loading_point_id" className="input" defaultValue={edit.loading_point_id || 'lp_ryd'}>{lk?.loading_points.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="الكمية (لتر)"><input name="quantity_liters" type="number" className="input" required defaultValue={edit.quantity_ml ? edit.quantity_ml / 1000 : ''} /></Field>
          <Field label="كل (يوم)"><input name="every_days" type="number" min="1" max="60" className="input" required defaultValue={edit.every_days || 7} /></Field>
          <Field label="أول موعد"><input name="next_date" type="date" className="input" min={today()} required defaultValue={edit.next_date || today(1)} /></Field>
          <Field label="الناقل المفضل (اختياري)"><select name="carrier_id" className="input" defaultValue={edit.carrier_id || ''}><option value="">يُختار عند الطلب</option>{cars?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="بداية النافذة"><input name="window_start" type="time" className="input" defaultValue={edit.window_start || '07:00'} /></Field>
          <Field label="نهاية النافذة"><input name="window_end" type="time" className="input" defaultValue={edit.window_end || '15:00'} /></Field>
        </div>
        <Alert tone="info">لا يُرسل أي طلب تلقائيًا: يصلك تنبيه قبل الموعد بيومين، ويُفتح نموذج الطلب جاهزًا لتختار الناقل وترفق مستند أرامكو.</Alert>
        <button className="btn primary">حفظ</button></form></Modal>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* المعدات: الاستهلاك والحدود والصيانة                                   */
/* ------------------------------------------------------------------ */
/** شريط تصدير: الفرع والمشروع والفترة، ثم Excel بكل السجلات المطابقة */
export function ReportBar({ path, label, extra = {}, project = true }) {
  const me = useMe(); const org = useApi('/org').data;
  const [f, setF] = useState({ branch_id: '', project_id: '', from: '', to: '' });
  return <div className="filters no-print">
    <BranchProjectFilter f={f} setF={setF} org={org} me={me} project={project} />
    <label className="field"><span>من</span><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
    <label className="field"><span>إلى</span><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
    <div className="grow" /><ExcelLink path={path} f={{ ...f, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v)) }} label={label} /></div>;
}

export function Equipment() {
  const me = useMe();
  const org = useApi('/org').data;
  const [pid, setPid] = useState('');
  const [only, setOnly] = useState('');
  const r = useApi('/equipment' + (pid ? '?project_id=' + pid : ''), [pid]);
  const [limits, setLimits] = useState(null);
  const [maint, setMaint] = useState(null);
  if (!r.data) return <Spinner />;
  const { summary: s } = r.data;
  const rows = r.data.rows.filter((x) => !only || (only === 'flags' ? x.flags.length : only === 'maint' ? x.maintenance_due.length : x.anomaly));
  return (
    <>
      <Title sub="معدل استهلاك كل معدة من قراءات العداد، مقارنة بالمعدات المماثلة، وحدود التعبئة عبر NFC، والصيانة المستحقة">المعدات والاستهلاك</Title>
      <ReportBar path="/export/consumption.xlsx" label="تقرير استهلاك الوقود Excel" extra={{ project_id: pid }} />
      <div className="grid g4 mb">
        <Kpi icon={Fuel} label="صرف آخر 30 يومًا" value={liters(s.used_30d_ml)} unit="لتر" foot={`${s.assets} معدة`} />
        <Kpi icon={Activity} tone={s.anomalies ? 'bad' : undefined} label="استهلاك غير طبيعي" value={s.anomalies} onClick={() => setOnly('anomaly')} foot="أعلى بـ35٪ من المماثلة" />
        <Kpi icon={Wrench} tone={s.maintenance_due ? 'warn' : undefined} label="صيانة مستحقة" value={s.maintenance_due} onClick={() => setOnly('maint')} />
        <Kpi icon={PiggyBank} tone={s.near_budget ? 'warn' : undefined} label="قرب الحد الشهري" value={s.near_budget} foot={`${s.idle} معدة بلا تزويد 30 يومًا`} />
      </div>
      <div className="filters">
        <select className="input" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">كل المشاريع</option>{org?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>
        {[['', 'الكل'], ['flags', 'تحتاج انتباه'], ['anomaly', 'استهلاك غير طبيعي'], ['maint', 'صيانة مستحقة']].map(([k, l]) => <button key={k} className={'btn sm ' + (only === k ? 'primary' : '')} onClick={() => setOnly(k)}>{l}</button>)}
      </div>
      <Card flush><div className="tscroll"><table className="t">
        <thead><tr><th>المعدة</th><th>العداد</th><th>معدل الاستهلاك</th><th>صرف 30 يومًا</th><th>هذا الشهر / الحد</th><th>حدود NFC</th><th>تنبيهات</th><th></th></tr></thead>
        <tbody>{rows.map((a) => (
          <tr key={a.id}>
            <td><a href={'/assets/' + a.id} onClick={go('/assets/' + a.id)}><b>{a.code}</b></a><div className="tiny muted">{a.name} · {a.project_code || '—'}</div></td>
            <td className="num small">{a.meter == null ? '—' : `${n(a.meter)} ${a.meter_type === 'km' ? 'كم' : 'س'}`}</td>
            <td>{a.rate == null ? <span className="tiny muted">عينة غير كافية</span> : <><b className="num" style={{ color: a.anomaly ? 'var(--bad)' : undefined }}>{a.rate}</b> <span className="tiny muted">{a.rate_unit}</span>{a.peer_median != null && <div className="tiny muted">المماثلة {a.peer_median}</div>}</>}</td>
            <td className="num">{liters(a.used_30d_ml)}<div className="tiny muted">{a.fuelings_30d} عملية</div></td>
            <td style={{ minWidth: 140 }}>{a.monthly_limit_ml ? <><span className="num small">{liters(a.month_ml)} / {liters(a.monthly_limit_ml)}</span><Meter value={a.month_ml} max={a.monthly_limit_ml} tone={a.budget_pct >= 90 ? 'warn' : ''} /></> : <span className="num small">{liters(a.month_ml)} <span className="tiny muted">بلا حد</span></span>}</td>
            <td className="tiny">{a.per_tx_limit_ml ? `عملية ${liters(a.per_tx_limit_ml)}` : ''}{a.daily_limit_ml ? ` · يوم ${liters(a.daily_limit_ml)}` : ''}{!a.per_tx_limit_ml && !a.daily_limit_ml && <span className="muted">بلا حدود</span>}</td>
            <td>{a.flags.map((f) => <div key={f}><Chip tone={f.includes('أعلى') ? 'bad' : 'warn'}>{f}</Chip></div>)}{a.maintenance_due.map((m) => <div key={m.id} className="tiny muted">{m.title}: {m.remaining <= 0 ? `متأخرة ${n(-m.remaining)}` : `باقي ${n(m.remaining)}`}</div>)}</td>
            <td><div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              {can(me, 'asset.manage') && allow(me, 'assets.edit') && <button className="btn sm ghost" title="حدود التعبئة" onClick={() => setLimits(a)}><ShieldCheck size={15} /></button>}
              <button className="btn sm ghost" title="الصيانة" onClick={() => setMaint(a.id)}><Wrench size={15} /></button></div></td>
          </tr>))}</tbody></table></div>{!rows.length && <Empty>لا توجد معدات تطابق الفلتر</Empty>}</Card>
      {limits && <LimitsModal a={limits} onClose={() => setLimits(null)} onDone={() => { setLimits(null); r.reload(); }} />}
      {maint && <MaintenanceModal id={maint} onClose={() => { setMaint(null); r.reload(); }} />}
    </>
  );
}

function LimitsModal({ a, onClose, onDone }) {
  const save = async (e) => { e.preventDefault(); try { await api(`/assets/${a.id}/limits`, { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) }); toast('حُدّثت حدود التعبئة — تُطبّق على قراءة NFC التالية'); onDone(); } catch (err) { fail(err); } };
  const v = (x) => (x ? x / 1000 : '');
  return <Modal title={`حدود تعبئة ${a.code}`} onClose={onClose}><form className="stack" onSubmit={save}>
    <div className="grid g3">
      <Field label="حد العملية (لتر)"><input name="per_tx_limit_liters" type="number" className="input" defaultValue={v(a.per_tx_limit_ml)} /></Field>
      <Field label="الحد اليومي (لتر)"><input name="daily_limit_liters" type="number" className="input" defaultValue={v(a.daily_limit_ml)} /></Field>
      <Field label="الحد الشهري (لتر)"><input name="monthly_limit_liters" type="number" className="input" defaultValue={v(a.monthly_limit_ml)} /></Field>
    </div>
    <Alert tone="info">يتحقق مشرف الوقود من هذه الحدود لحظة قراءة شريحة NFC للمعدة؛ أي تجاوز يتحول لاستثناء يحتاج موافقة.</Alert>
    <button className="btn primary">حفظ</button></form></Modal>;
}

function MaintenanceModal({ id, onClose }) {
  const me = useMe();
  const r = useApi(`/assets/${id}/maintenance`);
  const [adding, setAdding] = useState(false);
  const d = r.data;
  const add = async (e) => { e.preventDefault(); try { await api(`/assets/${id}/maintenance`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); setAdding(false); r.reload(); } catch (err) { fail(err); } };
  const done = async (p) => { const v = prompt(`قراءة العداد عند تنفيذ «${p.title}»`, d.meter ?? ''); if (v == null) return; try { await api(`/maintenance/${p.id}/done`, { method: 'POST', body: { meter_value: v } }); toast('سُجلت الصيانة'); r.reload(); } catch (e) { fail(e); } };
  return <Modal title={d ? `صيانة ${d.asset.code} — ${d.asset.name}` : 'الصيانة'} wide onClose={onClose}>
    {!d ? <Spinner /> : <div className="stack">
      <div className="small">آخر قراءة عداد من التزويد: <b className="num">{d.meter == null ? '—' : n(d.meter)}</b> {d.unit}</div>
      {d.plans.length ? d.plans.map((p) => { const pct = Math.min(100, Math.max(0, ((p.every_value - (p.remaining ?? p.every_value)) / p.every_value) * 100)); return (
        <div key={p.id} className="card" style={{ padding: 12 }}><div className="row"><b className="grow">{p.title}</b><span className="small muted">كل {n(p.every_value)} {d.unit}</span>
          <Chip tone={p.remaining == null ? '' : p.remaining <= 0 ? 'bad' : p.remaining <= p.every_value * 0.1 ? 'warn' : 'good'}>{p.remaining == null ? '—' : p.remaining <= 0 ? `متأخرة ${n(-p.remaining)} ${d.unit}` : `باقي ${n(p.remaining)} ${d.unit}`}</Chip>
          {can(me, 'asset.manage') && <button className="btn sm" onClick={() => done(p)}><CheckCircle2 size={14} /> نُفذت</button>}</div>
          <div style={{ marginTop: 8 }}><Meter value={pct} max={100} tone={p.remaining != null && p.remaining <= 0 ? 'bad' : ''} /></div>
          <div className="tiny muted" style={{ marginTop: 4 }}>آخر تنفيذ عند {n(p.last_done_value)} {d.unit}{p.last_done_at && ` · ${dOnly(p.last_done_at)}`} · القادمة عند {n(p.next_value)}</div></div>); })
        : <Empty>لا توجد خطط صيانة</Empty>}
      {can(me, 'asset.manage') && d.asset.meter_type !== 'none' && (adding ? <form className="row" onSubmit={add}><input name="title" className="input" placeholder="مثال: تغيير زيت المحرك" required style={{ maxWidth: 240 }} /><input name="every_value" type="number" className="input" placeholder={`كل كم ${d.unit}`} required style={{ maxWidth: 140 }} /><button className="btn primary sm">إضافة</button></form>
        : <button className="btn sm" onClick={() => setAdding(true)}><Plus size={14} /> خطة صيانة</button>)}
      {d.events.length > 0 && <><h4>السجل</h4>{d.events.map((e) => <div key={e.id} className="small">{e.title} · عند {n(e.meter_value)} {d.unit} · {dt(e.done_at)} · {e.done_by_name}</div>)}</>}
    </div>}
  </Modal>;
}

/* ------------------------------------------------------------------ */
/* الميزانيات                                                           */
/* ------------------------------------------------------------------ */
export function Budgets() {
  const me = useMe();
  const r = useApi('/budgets');
  if (!r.data) return <Spinner />;
  return (
    <>
      <Title sub="لكل مشروع: المطلوب من الناقلين، والمستلم في الموقع، والمصروف على المعدات، مقابل الميزانية">الميزانيات</Title>
      <ReportBar path="/export/projects.xlsx" label="تقرير الفروع والمشاريع Excel" />
      <div className="stack">{r.data.map((p) => (
        <Card key={p.id} title={<a href={'/projects/' + p.id} onClick={go('/projects/' + p.id)}>{p.code} — {p.name}</a>} actions={p.alert ? <Chip tone="warn">تجاوز 85٪</Chip> : p.budget_pct != null ? <Chip tone="good">{p.budget_pct}٪ مستخدم</Chip> : <Chip>بلا ميزانية لترية</Chip>}>
          <div className="funnel">
            {[['المطلوب', p.requested_ml, FileText], ['المستلم في الموقع', p.received_ml, Truck], ['المصروف على المعدات', p.issued_ml, Fuel], ['الرصيد بالموقع', p.in_stock_ml, Container]].map(([l, v, I]) => (
              <div key={l} className="funnel-step"><I size={18} color="var(--brand)" /><div className="tiny muted">{l}</div><b className="num" style={{ fontSize: 19 }}>{liters(v)}</b><span className="tiny muted">لتر</span></div>))}
          </div>
          {p.budget_ml && <div className="mt"><div className="row small"><span className="grow">الميزانية {liters(p.budget_ml)} لتر</span><span>المتبقي <b className="num">{liters(p.remaining_ml)}</b> لتر</span></div><Meter value={p.issued_ml} max={p.budget_ml} tone={p.alert ? 'warn' : ''} /></div>}
          <div className="grid g2 mt">
            <div><div className="small muted mb" style={{ marginBottom: 6 }}>الأعلى استهلاكًا</div>{p.top_assets.map((a) => <div key={a.code} className="row small"><b>{a.code}</b><span className="grow muted">{a.name}</span><span className="num">{liters(a.ml)} لتر</span></div>)}{!p.top_assets.length && <span className="small muted">لا صرف بعد</span>}</div>
            {can(me, 'price.view') && <div><div className="small muted" style={{ marginBottom: 6 }}>التكاليف</div><dl className="kv"><dt>النقل</dt><dd className="num">{sar(p.transport_halalas)} ر.س</dd><dt>الوقود المصروف</dt><dd className="num">{sar(p.fuel_cost_halalas)} ر.س</dd>{p.budget_halalas && <><dt>الميزانية المالية</dt><dd className="num">{sar(p.budget_halalas)} ر.س</dd></>}</dl></div>}
          </div>
        </Card>))}</div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* المالية: الفواتير ومطابقة الطلب والتسليم والفاتورة                    */
/* ------------------------------------------------------------------ */
export function Finance() {
  const [st, setSt] = useState('');
  const [m, setM] = useState('');
  const r = useApi('/finance' + (st ? '?status=' + st : ''), [st]);
  if (!r.data) return <Spinner />;
  const { totals: t } = r.data;
  const rows = r.data.rows.filter((x) => !m || x.match === m);
  return (
    <>
      <Title sub="كل فاتورة مطابقة ثلاثيًا: السعر المتفق في الطلب ← الكمية المسلّمة وتأكيد المستلم والإثباتات ← المبلغ المفوتر">المالية</Title>
      <div className="grid g4 mb">
        <Kpi icon={Receipt} label="إجمالي الفواتير" value={sar(t.total_halalas)} unit="ر.س" foot={`${t.invoices} فاتورة · ض.ق.م ${sar(t.vat_halalas)}`} />
        <Kpi icon={Wallet} tone="good" label="المدفوع" value={sar(t.paid_halalas)} unit="ر.س" />
        <Kpi icon={Clock} tone={t.overdue_halalas ? 'bad' : 'warn'} label="المتبقي" value={sar(t.outstanding_halalas)} unit="ر.س" foot={t.overdue_halalas ? `منها ${sar(t.overdue_halalas)} متأخرة` : 'لا متأخرات'} />
        <Kpi icon={ShieldCheck} tone={t.review ? 'warn' : 'good'} label="المطابقة" value={`${t.matched}/${t.invoices}`} foot={t.review ? `${t.review} تحتاج مراجعة` : 'كلها مطابقة'} onClick={() => setM(t.review ? 'review' : '')} />
      </div>
      <div className="filters">
        {[['', 'كل الحالات'], ['issued', 'مصدرة'], ['partially_paid', 'مسددة جزئيًا'], ['paid', 'مسددة']].map(([k, l]) => <button key={k} className={'btn sm ' + (st === k ? 'primary' : '')} onClick={() => setSt(k)}>{l}</button>)}
        <span className="muted small">·</span>
        {[['', 'كل المطابقات'], ['matched', 'مطابقة'], ['review', 'تحتاج مراجعة']].map(([k, l]) => <button key={k} className={'btn sm ' + (m === k ? 'primary' : '')} onClick={() => setM(k)}>{l}</button>)}
        <div className="grow" /><a className="btn sm" href={`/api/finance?format=xlsx&token=${auth.token}${st ? '&status=' + st : ''}`}><Download size={14} /> Excel</a>
      </div>
      <Card flush><div className="tscroll"><table className="t">
        <thead><tr><th>الفاتورة</th><th>الرحلة / الناقل</th><th>المطلوب ← المسلّم</th><th>الأجرة المتفقة ← المفوترة</th><th>الإجمالي</th><th>المتبقي</th><th>المطابقة</th></tr></thead>
        <tbody>{rows.map((x) => (
          <tr key={x.id} className="click" onClick={() => navigate('/trips/' + x.trip_id)}>
            <td className="num"><b>{x.number}</b><div className="tiny muted">{dOnly(x.issued_at)} · يستحق {dOnly(x.due_at)}</div></td>
            <td className="small"><span className="num">{x.trip_number}</span> · {x.project_code}<div className="tiny muted">{x.carrier_name}</div></td>
            <td className="num small">{liters(x.requested_ml)} ← <b style={{ color: x.requested_ml !== x.delivered_ml ? 'var(--warn)' : undefined }}>{liters(x.delivered_ml)}</b></td>
            <td className="num small">{sar(x.expected_transport_halalas)} ← <b style={{ color: x.expected_transport_halalas !== x.transport_halalas ? 'var(--bad)' : undefined }}>{sar(x.transport_halalas)}</b></td>
            <td className="num"><b>{sar(x.total_halalas)}</b></td>
            <td className="num">{x.outstanding_halalas ? <span style={{ color: x.overdue ? 'var(--bad)' : undefined }}>{sar(x.outstanding_halalas)}</span> : <Chip tone="good">مسددة</Chip>}</td>
            <td>{x.match === 'matched' ? <Chip tone="good"><CheckCircle2 size={12} /> مطابقة</Chip> : <><Chip tone="warn">تحتاج مراجعة</Chip>{x.issues.map((i) => <div key={i} className="tiny muted">{i}</div>)}</>}</td>
          </tr>))}</tbody></table></div>{!rows.length && <Empty>لا توجد فواتير</Empty>}</Card>
      {r.data.by_carrier.length > 0 && <Card className="mt" title="حسب الناقل" flush><table className="t"><tbody>{r.data.by_carrier.map((c) => <tr key={c.carrier_id}><td><b>{c.carrier_name}</b></td><td className="num">{c.invoices} فاتورة</td><td className="num">{sar(c.total_halalas)} ر.س</td><td className="num">متبقي {sar(c.outstanding_halalas)}</td></tr>)}</tbody></table></Card>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* سجل الشحنة القابل للتدقيق                                             */
/* ------------------------------------------------------------------ */
const STAGE_TONE = { document: 'info', order: 'brand', offer: 'brand', assignment: 'brand', execution: '', proof: '', delivery: 'good', inventory: 'good', fueling: 'warn', finance: 'info', close: 'dark' };
export function Chain({ id }) {
  const r = useApi(`/trips/${id}/chain`);
  const [all, setAll] = useState(false);
  if (r.error) return <Empty>{r.error.message}</Empty>;
  if (!r.data) return <Spinner />;
  const { trip: t, totals: x, events } = r.data;
  const fuel = events.filter((e) => e.stage === 'fueling');
  const shown = all ? events : [...events.filter((e) => e.stage !== 'fueling'), ...fuel.slice(0, 6)];
  return (
    <>
      <Title sub={`${t.order_number} · مستند ${t.doc_number || '—'} · ${t.status_ar}`}>سجل الشحنة {t.number}</Title>
      <div className="row mb no-print"><button className="btn sm" onClick={() => navigate('/trips/' + id)}>صفحة الرحلة</button><div className="grow" /><button className="btn sm" onClick={() => print()}><Printer size={14} /> طباعة / PDF</button></div>
      <div className="funnel mb">
        {[['مصرح في المستند', x.authorized_ml], ['مطلوب', x.ordered_ml], ['محمّل', x.loaded_ml], ['مسلّم', x.delivered_ml], ['معبأ للمعدات', x.issued_ml]].map(([l, v]) => (
          <div key={l} className="funnel-step"><div className="tiny muted">{l}</div><b className="num" style={{ fontSize: 19 }}>{liters(v)}</b><span className="tiny muted">لتر</span></div>))}
      </div>
      <Card title={`${events.length} حدثًا من المستند حتى التعبئة`} icon={<Link2 size={17} color="var(--brand)" />}>
        <ul className="tl">{shown.map((e, i) => (
          <li key={i} className="done"><div className="row" style={{ gap: 6 }}><Chip tone={STAGE_TONE[e.stage]}>{e.stage_ar}</Chip><b className="small">{e.title}</b>{e.fueling_id && <a className="tiny" href={'/fuelings/' + e.fueling_id} onClick={go('/fuelings/' + e.fueling_id)} style={{ color: 'var(--brand)' }}>{e.number}</a>}</div>
            {e.detail && <div className="small" style={{ marginTop: 2 }}>{e.detail}</div>}
            <div className="tiny muted">{dt(e.at)}{e.server_at && e.server_at !== e.at ? ` · استلام الخادم ${dt(e.server_at)}` : ''}{e.lat ? ` · ${e.lat.toFixed(4)}, ${e.lng.toFixed(4)}` : ''}</div></li>))}</ul>
        {fuel.length > 6 && !all && <button className="btn sm no-print" onClick={() => setAll(true)}>عرض كل عمليات التعبئة ({fuel.length})</button>}
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* حجز موعد دخول الصهريج (داخل صفحة الرحلة)                              */
/* ------------------------------------------------------------------ */
export function SlotPicker({ trip, stop, onDone }) {
  const day = (stop.slot_start || trip.window_start || new Date().toISOString());
  const date = new Date(new Date(day).getTime() + 3 * 3600e3).toISOString().slice(0, 10);
  const [d, setD] = useState(date);
  const r = useApi(`/sites/${stop.site_id}/slots?date=${d}`, [d]);
  const book = async (s) => { try { await api(`/trips/${trip.id}/stops/${stop.id}/slot`, { method: 'POST', body: { start: s.start } }); toast('حُجز موعد الدخول'); r.reload(); onDone(); } catch (e) { fail(e); } };
  return (
    <div className="card" style={{ padding: 12, background: 'var(--surface-2)', marginBottom: 10 }}>
      <div className="row small" style={{ fontWeight: 700 }}><CalendarDays size={14} /> موعد دخول الصهريج
        {stop.slot_start ? <Chip tone="good">{dt(stop.slot_start)}</Chip> : <Chip tone="warn">غير محجوز</Chip>}<div className="grow" />
        <input type="date" className="input" style={{ maxWidth: 150, padding: '4px 8px' }} value={d} onChange={(e) => setD(e.target.value)} /></div>
      {!r.data ? <Spinner /> : <div className="slots mt">{r.data.slots.map((s) => {
        const mine = stop.slot_start === s.start;
        return <button key={s.start} type="button" className={'slot' + (mine ? ' on' : '') + (!s.free && !mine ? ' full' : '')} disabled={!s.free && !mine} onClick={() => !mine && book(s)} title={s.trips.map((x) => x.number).join('، ')}>
          <b>{s.hour}</b><span className="tiny">{mine ? 'موعدك' : s.free ? `متاح ${s.free}/${s.capacity}` : 'ممتلئ'}</span></button>; })}</div>}
      {r.data && <div className="tiny muted mt">ساعات الاستلام {r.data.site.receiving_hours || '06:00 – 18:00'} · حتى {r.data.site.max_trucks_per_hour} صهريج في الساعة</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* الناقل: تقويم الأسطول                                                */
/* ------------------------------------------------------------------ */
export function FleetCalendar() {
  const [from, setFrom] = useState(today());
  const r = useApi(`/carrier/calendar?from=${from}&days=7`, [from]);
  const shift = (k) => setFrom(new Date(new Date(from + 'T12:00:00Z').getTime() + k * 864e5).toISOString().slice(0, 10));
  if (!r.data) return <Spinner />;
  const c = r.data;
  return (
    <>
      <Title sub="كل صهريج وسائق على مدى أسبوع: الرحلات المسندة، الأيام الفارغة، والوثائق المنتهية">تقويم الأسطول</Title>
      <div className="filters"><button className="btn sm" onClick={() => shift(-7)}>الأسبوع السابق</button><button className="btn sm" onClick={() => setFrom(today())}>اليوم</button><button className="btn sm" onClick={() => shift(7)}>الأسبوع التالي</button>
        <div className="grow" />{c.unassigned.length > 0 && <Chip tone="warn">{c.unassigned.length} رحلة مقبولة بلا صهريج: {c.unassigned.map((t) => t.number).join('، ')}</Chip>}</div>
      <Card flush title="الصهاريج"><div className="tscroll"><table className="t cal">
        <thead><tr><th>الصهريج</th>{c.days.map((d) => <th key={d} className={d === today() ? 'today' : ''}>{dayName(d)}<div className="tiny muted">{dayNum(d)}</div></th>)}</tr></thead>
        <tbody>{c.vehicles.map((v) => (
          <tr key={v.id}><td><b>{v.plate}</b><div className="tiny muted">{liters(v.capacity_ml)} لتر</div>{v.status !== 'active' ? <Chip tone="warn">{v.status === 'maintenance' ? 'صيانة' : 'موقوف'}</Chip> : v.docs_expired ? <Chip tone="bad">وثائق منتهية</Chip> : null}</td>
            {v.days.map((d) => <td key={d.date} className={d.date === today() ? 'today' : ''}>{d.trips.map((t) => <a key={t.id} href={'/trips/' + t.id} onClick={go('/trips/' + t.id)} className={'cal-trip ' + (TRIP_TONE[t.status] || '')}>
              <b className="num">{t.number.replace('FA-TRP-', '#')}</b><span>{new Date(new Date(t.planned_start).getTime() + 3 * 3600e3).toISOString().slice(11, 16)} · {t.cities}</span></a>)}
              {!d.trips.length && v.status === 'active' && !v.docs_expired && <span className="cal-free">متاح</span>}</td>)}</tr>))}</tbody></table></div></Card>
      <Card className="mt" flush title="السائقون"><div className="tscroll"><table className="t cal">
        <thead><tr><th>السائق</th>{c.days.map((d) => <th key={d}>{dayName(d)}</th>)}</tr></thead>
        <tbody>{c.drivers.map((d) => <tr key={d.id}><td><b>{d.name}</b>{d.status !== 'active' && <Chip tone="warn">موقوف</Chip>}</td>{d.days.map((x) => <td key={x.date}>{x.trips.map((t) => <div key={t.id} className="tiny"><span className="num">{t.number.replace('FA-TRP-', '#')}</span></div>)}</td>)}</tr>)}</tbody></table></div></Card>
      <Card className="mt" title="إشغال الأسطول"><div className="row" style={{ gap: 6, alignItems: 'flex-end' }}>{c.utilization.map((u) => <div key={u.date} style={{ flex: 1, textAlign: 'center' }}>
        <div style={{ height: 70, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}><div style={{ width: '60%', height: `${u.usable ? (u.busy / u.usable) * 100 : 0}%`, minHeight: u.busy ? 3 : 0, background: 'var(--brand)', borderRadius: 6 }} /></div>
        <div className="tiny"><b className="num">{u.busy}/{u.usable}</b></div><div className="tiny muted">{dayName(u.date)}</div></div>)}</div>
        <div className="tiny muted mt">الأيام منخفضة الإشغال فرصة لنشر سعتك عبر الأسعار المعلنة أو عروض الأسعار.</div></Card>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* الناقل: كشف المستحقات لكل رحلة                                       */
/* ------------------------------------------------------------------ */
export function Statement() {
  const [f, setF] = useState({ from: today(-90), to: today() });
  const qs = `from=${f.from}&to=${f.to}`;
  const r = useApi('/carrier/statement?' + qs, [qs]);
  if (!r.data) return <Spinner />;
  const t = r.data.totals;
  return (
    <>
      <Title sub="مستحق لكل رحلة مسلّمة: الكمية، تأكيد المستلم، رقم المستحق، وحالة الدفع">كشف المستحقات</Title>
      <div className="filters"><Field label="من"><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field label="إلى"><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <div className="grow" /><a className="btn sm" href={`/api/carrier/statement?${qs}&format=xlsx&token=${auth.token}`}><Download size={14} /> Excel</a></div>
      <div className="grid g4 mb">
        <Kpi icon={Truck} label="رحلات مسلّمة" value={t.trips} foot={`${liters(t.delivered_ml)} لتر`} />
        <Kpi icon={Receipt} label="إجمالي المستحق" value={sar(t.earned_halalas)} unit="ر.س" />
        <Kpi icon={Wallet} tone="good" label="المدفوع" value={sar(t.paid_halalas)} unit="ر.س" />
        <Kpi icon={Clock} tone={t.overdue_halalas ? 'bad' : 'warn'} label="المتبقي" value={sar(t.due_halalas)} unit="ر.س" foot={t.overdue_halalas ? `متأخر ${sar(t.overdue_halalas)}` : 'لا متأخرات'} />
      </div>
      <Card flush><div className="tscroll"><table className="t">
        <thead><tr><th>الرحلة</th><th>العميل</th><th>التسليم</th><th>المسلّم</th><th>المستلم</th><th>المستحق</th><th>الحالة</th></tr></thead>
        <tbody>{r.data.rows.map((x) => <tr key={x.trip_id} className="click" onClick={() => navigate('/trips/' + x.trip_id)}>
          <td className="num"><b>{x.trip_number}</b><div className="tiny muted">{x.settlement_number}</div></td><td>{x.client_name}</td><td className="small">{dt(x.delivered_at)}</td>
          <td className="num">{liters(x.delivered_ml)}</td><td><Chip tone={x.receipt_ar === 'مؤكد' ? 'good' : x.receipt_ar === 'باعتراض' ? 'bad' : 'warn'}>{x.receipt_ar}</Chip></td>
          <td className="num"><b>{sar(x.amount_halalas)}</b></td><td><Chip tone={x.status === 'paid' ? 'good' : x.overdue ? 'bad' : 'warn'}>{x.status_ar}</Chip><div className="tiny muted">{x.status === 'paid' ? dOnly(x.paid_at) : 'يستحق ' + dOnly(x.due_at)}</div></td></tr>)}</tbody></table></div>
        {!r.data.rows.length && <Empty>لا توجد رحلات مسلّمة في الفترة</Empty>}</Card>
    </>
  );
}
