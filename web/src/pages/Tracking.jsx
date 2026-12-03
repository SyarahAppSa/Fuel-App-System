// «التتبع»: خريطة الأسطول، سجل المسارات، مواقع العميل، التنبيهات، التقارير، وطلب التفعيل
import React, { useEffect, useMemo, useState } from 'react';
import { MapPinned, Search, Navigation, Clock, Gauge, BatteryMedium, Power, Route, History, Play, Pause, Bell, FileSpreadsheet, Plus, CheckCircle2, Radio, Truck, ExternalLink, Satellite } from 'lucide-react';
import { api, useApi, navigate, auth, dt, fail, toast, n, today, query, usePath } from '../lib.js';
import { Card, Chip, Spinner, Empty, Alert, Field, Modal } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';
import { TrackMap, STATUS_COLOR } from './TrackMap.jsx';

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();
const TONE = { active: 'good', stale: '', pending: 'warn', off: '' };
const ago = (iso) => { if (!iso) return '—'; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'الآن' : m < 60 ? `قبل ${m} دقيقة` : m < 1440 ? `قبل ${Math.round(m / 60)} ساعة` : `قبل ${Math.round(m / 1440)} يوم`; };
const hm = (iso) => new Date(iso).toLocaleTimeString('ar-SA-u-nu-latn', { timeZone: 'Asia/Riyadh', hour: 'numeric', minute: '2-digit' });
const localDT = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 16);
const TABS = [['', 'خريطة الأسطول', MapPinned], ['history', 'سجل المسارات', History], ['geofences', 'مواقع العميل', Navigation], ['alerts', 'التنبيهات', Bell], ['reports', 'التقارير', FileSpreadsheet], ['activation', 'التفعيل', Radio]];
const canManage = (me) => ['client_admin', 'carrier_admin'].includes(me.role) || can(me, 'asset.manage', 'carrier.fleet', 'carrier.dispatch');

export function Tracking() {
  const path = usePath();
  const tab = path.split('?')[0].split('/')[2] || '';
  const go = (t) => navigate('/tracking' + (t ? '/' + t : ''));
  return (
    <>
      <Title sub="خدمة اختيارية للأصول التي فعّلت تتبعها: آخر موقع، سجل الحركة، المواقع والتنبيهات">التتبع</Title>
      <div className="tabs">{TABS.map(([k, l, I]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)}><I size={15} style={{ verticalAlign: -2 }} /> {l}</button>)}</div>
      {tab === '' && <FleetMap />}{tab === 'history' && <TrackHistory />}{tab === 'geofences' && <Geofences />}{tab === 'alerts' && <Alerts />}{tab === 'reports' && <Reports />}{tab === 'activation' && <Activation />}
    </>
  );
}

/* ---------------- بطاقة الأصل ---------------- */
function AssetPanel({ r, onHistory }) {
  const f = r.last_fix || {};
  const stale = r.status === 'stale';
  return (
    <div className="tk-card" data-target={r.key}>
      <div className="row"><span className="tk-kind">{r.kind_ar}</span><b className="grow" style={{ fontSize: 17 }}>{r.label}</b><Chip tone={TONE[r.status]}>{r.status_ar}</Chip></div>
      <div className="small muted">{r.name}{r.project_code ? ` · ${r.project_code}` : ''}{r.trip ? ` · رحلة ${r.trip.number}` : ''}</div>
      {stale && <Alert tone="warn">انقطع التحديث منذ {r.stale_for_min} دقيقة — المعروض <b>آخر موقع معروف</b>.</Alert>}
      <dl className="tk-dl">
        <dt>{stale ? 'آخر موقع معروف' : 'آخر موقع صالح'}</dt><dd>{f.measured_at ? <>{dt(f.measured_at)} <span className="muted tiny">({ago(f.measured_at)})</span></> : 'لا يوجد'}</dd>
        <dt>آخر اتصال للجهاز</dt><dd>{r.last_contact_at ? <>{dt(r.last_contact_at)} <span className="muted tiny">({ago(r.last_contact_at)})</span></> : 'لم يتصل بعد'}</dd>
        <dt>الحركة</dt><dd>{stale ? '—' : r.moving ? <><Navigation size={13} /> يتحرك {f.speed_kmh != null && <b className="num">{Math.round(f.speed_kmh)} كم/س</b>}</> : 'متوقف'}</dd>
        {f.ignition != null && <><dt>التشغيل</dt><dd><Power size={13} /> {f.ignition ? 'المحرك يعمل' : 'المحرك متوقف'}</dd></>}
        {f.battery_pct != null && <><dt>البطارية</dt><dd><BatteryMedium size={13} /> <span className="num">{Math.round(f.battery_pct)}٪</span></dd></>}
        {f.engine_hours != null && <><dt>ساعات التشغيل</dt><dd className="num">{n(f.engine_hours, 1)}</dd></>}
        {f.lat != null && <><dt>الإحداثيات</dt><dd className="num ltr tiny">{f.lat.toFixed(5)}, {f.lng.toFixed(5)}</dd></>}
        {r.device && <><dt>الجهاز</dt><dd className="tiny">{r.device.model || r.device.provider} · {r.device.serial}</dd></>}
      </dl>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {r.type !== 'vehicle' || !r.trip ? <button className="btn sm primary" onClick={onHistory}><History size={14} /> سجل المسار</button> : null}
        {r.trip && <button className="btn sm primary" onClick={() => navigate('/trips/' + r.trip.id)}><Truck size={14} /> فتح الرحلة</button>}
        {r.type === 'asset' && <button className="btn sm" onClick={() => navigate('/assets/' + r.id)}><ExternalLink size={14} /> سجل المعدة</button>}
        {r.type === 'tank' && <button className="btn sm" onClick={() => navigate('/tanks/' + r.id)}><ExternalLink size={14} /> سجل الصهريج</button>}
      </div>
    </div>
  );
}

/* ---------------- خريطة الأسطول ---------------- */
function FleetMap() {
  const me = useMe();
  const org = useApi(me.company.type === 'client' ? '/org' : null).data;
  const [f, setF] = useState({ q: '', branch_id: '', project_id: '', status: '' });
  const r = useApi('/tracking/fleet?' + qsOf(f), [qsOf(f)]);
  const [sel, setSel] = useState(query().target || null); const [fit, setFit] = useState(1);
  useEffect(() => { const t = setInterval(() => r.reload(), 15000); return () => clearInterval(t); }, [qsOf(f)]);
  const rows = r.data?.rows || [];
  const cur = rows.find((x) => x.key === sel);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setFit(fit + 1); };
  return (
    <>
      {r.data && <div className="mb"><StatBar icon={Satellite} items={[['أصول متتبعة', r.data.counts.total], ['نشط', r.data.counts.active], ['يتحرك الآن', r.data.counts.moving], ['منقطع التحديث', r.data.counts.stale]]} /></div>}
      <div className="tk-layout">
        <div className="card tk-side">
          <div className="tk-search"><Search size={16} /><input placeholder="رقم الأصل أو اللوحة" value={f.q} onChange={set('q')} /></div>
          <div className="tk-filters">
            {org?.branches?.length > 0 && !me.scope_branch_id && <select className="input" value={f.branch_id} onChange={set('branch_id')}><option value="">كل الفروع</option>{org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
            {org && !me.scope_project_id && <select className="input" value={f.project_id} onChange={set('project_id')}><option value="">كل المشاريع</option>{org.projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select>}
            <select className="input" value={f.status} onChange={set('status')}><option value="">كل الحالات</option><option value="active">نشط</option><option value="stale">منقطع التحديث</option><option value="pending">بانتظار الربط</option></select>
          </div>
          {r.loading && !r.data ? <Spinner /> : !rows.length ? <Empty>لا توجد أصول متتبعة — فعّل التتبع من تبويب «التفعيل»</Empty> : <div className="tk-list">{rows.map((x) => (
            <button key={x.key} className={'tk-item' + (sel === x.key ? ' on' : '')} onClick={() => setSel(x.key)} data-item={x.key}>
              <span className="tk-st" style={{ background: STATUS_COLOR[x.status] }} />
              <span className="grow"><b>{x.label}</b> <span className="tiny muted">{x.kind_ar}</span><span className="tiny muted" style={{ display: 'block' }}>{x.status === 'stale' ? `آخر موقع معروف ${ago(x.last_fix?.measured_at)}` : x.moving ? `يتحرك ${Math.round(x.last_fix?.speed_kmh || 0)} كم/س` : x.last_fix ? `متوقف · ${ago(x.last_fix.measured_at)}` : x.status_ar}</span></span>
              {x.trip && <Chip tone="info">{x.trip.number}</Chip>}
            </button>))}</div>}
        </div>
        <div className="stack" style={{ gap: 12, minWidth: 0 }}>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <TrackMap height={520} fitKey={fit} focus={cur?.last_fix ? { key: sel, lat: cur.last_fix.lat, lng: cur.last_fix.lng } : null}
              markers={rows.filter((x) => x.last_fix).map((x) => ({ key: x.key, lat: x.last_fix.lat, lng: x.last_fix.lng, color: STATUS_COLOR[x.status], label: x.label, moving: x.moving, heading: x.last_fix.heading, selected: sel === x.key,
                title: `${x.label} — ${x.status_ar}`, onClick: () => setSel(x.key) }))}
              circles={cur?.site_lat ? [{ lat: cur.site_lat, lng: cur.site_lng, radius: 400, label: cur.site_name, color: '#6172f3', dashed: true }] : []} />
          </div>
          {cur && <AssetPanel r={cur} onHistory={() => navigate(`/tracking/history?target=${cur.key}`)} />}
        </div>
      </div>
    </>
  );
}

/* ---------------- سجل المسارات مع إعادة العرض ---------------- */
function TrackHistory() {
  const assets = useApi('/tracking/fleet').data?.rows || [];
  const [target, setTarget] = useState(query().target || '');
  const [rng, setRng] = useState({ from: localDT(Date.now() - 6 * 3600e3), to: localDT(Date.now()) });
  const key = target && `${target}|${rng.from}|${rng.to}`;
  const [type, id] = (target || ':').split(':');
  const r = useApi(target && type !== 'vehicle' ? `/tracking/history/${type}/${id}?from=${encodeURIComponent(new Date(rng.from + '+03:00').toISOString())}&to=${encodeURIComponent(new Date(rng.to + '+03:00').toISOString())}` : null, [key]);
  const [pos, setPos] = useState(null); const [play, setPlay] = useState(false);
  useEffect(() => { if (!target && assets.length) setTarget(assets.find((a) => a.type !== 'vehicle')?.key || ''); }, [assets.length]);
  const h = r.data; const pts = h?.points || [];
  useEffect(() => { setPos(pts.length ? pts.length - 1 : null); setPlay(false); }, [h]);
  useEffect(() => { if (!play) return; const t = setInterval(() => setPos((p) => { if (p >= pts.length - 1) { setPlay(false); return p; } return p + 1; }), 120); return () => clearInterval(t); }, [play, pts.length]);
  // المسار مقسّم: حركة متصلة، والانقطاع خط متقطع أحمر بين آخر نقطة قبله وأول نقطة بعده
  const paths = useMemo(() => {
    if (!h) return [];
    const out = []; let cur = [];
    const gaps = h.segments.filter((s) => s.kind === 'gap');
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]; const prev = pts[i - 1];
      if (prev && gaps.some((g) => g.from === prev.measured_at && g.to === p.measured_at)) { out.push({ points: cur, color: '#1a2bd0' }); out.push({ points: [[prev.lat, prev.lng], [p.lat, p.lng]], color: '#d92d20', dashed: true, weight: 3 }); cur = []; }
      cur.push([p.lat, p.lng]);
    }
    out.push({ points: cur, color: '#1a2bd0' });
    if (pos != null && pos < pts.length - 1) out.push({ points: pts.slice(0, pos + 1).map((p) => [p.lat, p.lng]), color: '#f79009', weight: 5 });
    return out;
  }, [h, pos]);
  const at = pos != null ? pts[pos] : null;
  const SEG = { move: ['info', 'حركة'], stop: ['', 'توقف'], gap: ['bad', 'انقطاع بيانات'] };
  return (
    <>
      <div className="card fcard"><div className="fgrid">
        <label className="field"><span>الأصل</span><select className="input" value={target} onChange={(e) => setTarget(e.target.value)} data-target-select><option value="">اختر الأصل</option>{assets.filter((a) => a.type !== 'vehicle').map((a) => <option key={a.key} value={a.key}>{a.label} — {a.kind_ar}</option>)}</select></label>
        <label className="field"><span>من</span><input type="datetime-local" className="input" value={rng.from} onChange={(e) => setRng({ ...rng, from: e.target.value })} /></label>
        <label className="field"><span>إلى</span><input type="datetime-local" className="input" value={rng.to} onChange={(e) => setRng({ ...rng, to: e.target.value })} /></label>
      </div><div className="tiny muted" style={{ marginTop: 6 }}>مسارات صهاريج الناقلين تُعرض داخل صفحة الرحلة خلال فترة الرحلة فقط.</div></div>
      {!target ? <Empty>اختر أصلًا لعرض مساره</Empty> : !h ? <Spinner /> : <>
        <div className="mb mt"><StatBar icon={Route} items={[['المسافة', h.distance_km == null ? 'بيانات غير كافية' : `${n(h.distance_km, 1)} كم`], ['حركة', `${h.moving_min} د`], ['توقف', `${h.stopped_min} د`], ['انقطاع', `${h.gap_min} د`], ['نقاط', pts.length]]} /></div>
        <div className="tk-layout">
          <Card title="التسلسل الزمني" flush>
            {!h.segments.length ? <Empty>لا توجد بيانات في الفترة</Empty> : <div className="tk-timeline">{h.segments.map((s, i) => (
              <div key={i} className={'tk-seg ' + s.kind}><Chip tone={SEG[s.kind][0]}>{SEG[s.kind][1]}</Chip><span className="small"><b>{hm(s.from)}</b> ← {hm(s.to)} · {s.minutes} دقيقة{s.distance_m ? ` · ${n(s.distance_m / 1000, 1)} كم` : ''}{s.place ? ` · ${s.place}` : ''}</span></div>))}</div>}
            {h.visits.length > 0 && <div style={{ padding: '10px 14px', borderTop: '1px solid var(--line)' }}><b className="small">الدخول والخروج من المواقع</b>{h.visits.map((v) => <div key={v.id} className="tiny" style={{ marginTop: 4 }}>{v.name}: دخل {hm(v.entered_at)}{v.exited_at ? ` · خرج ${hm(v.exited_at)}` : ' · ما زال داخله'}</div>)}</div>}
          </Card>
          <div className="stack" style={{ gap: 10, minWidth: 0 }}>
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <TrackMap height={480} fitKey={key} paths={paths}
                markers={[...(pts[0] ? [{ key: 'start', lat: pts[0].lat, lng: pts[0].lng, color: '#079455', label: 'البداية' }] : []),
                  ...h.segments.filter((s) => s.kind === 'stop' && s.minutes >= 5).map((s, i) => ({ key: 'stop' + i, lat: s.lat, lng: s.lng, color: '#667085', title: `توقف ${s.minutes} دقيقة (${hm(s.from)})` })),
                  ...(at ? [{ key: 'now', lat: at.lat, lng: at.lng, color: '#f79009', label: hm(at.measured_at), selected: true }] : [])]}
                circles={h.target.site_lat ? [{ lat: h.target.site_lat, lng: h.target.site_lng, radius: 400, label: h.target.site_name, color: '#6172f3', dashed: true }] : []} />
            </div>
            {pts.length > 1 && <div className="card tk-player">
              <button className="btn sm primary" onClick={() => { if (pos >= pts.length - 1) setPos(0); setPlay(!play); }}>{play ? <Pause size={14} /> : <Play size={14} />} {play ? 'إيقاف' : 'إعادة العرض'}</button>
              <input type="range" min="0" max={pts.length - 1} value={pos ?? 0} onChange={(e) => { setPlay(false); setPos(Number(e.target.value)); }} className="grow" />
              <span className="small num">{at ? `${hm(at.measured_at)} · ${Math.round(at.speed_kmh || 0)} كم/س` : ''}</span>
            </div>}
          </div>
        </div>
      </>}
    </>
  );
}

/* ---------------- مواقع العميل (النطاقات) ---------------- */
function Geofences() {
  const me = useMe();
  const g = useApi('/tracking/geofences');
  const org = useApi(me.company.type === 'client' ? '/org' : null).data;
  const [f, setF] = useState({ from: today(-7), to: today() });
  const v = useApi('/tracking/visits?' + qsOf(f), [qsOf(f)]);
  const [edit, setEdit] = useState(null);
  const manage = canManage(me);
  const save = async () => { try { await api('/tracking/geofences' + (edit.id ? '/' + edit.id : ''), { method: edit.id ? 'PUT' : 'POST', body: edit }); toast('حُفظ الموقع'); setEdit(null); g.reload(); } catch (e) { fail(e); } };
  const list = g.data || [];
  return (
    <>
      <div className="tk-layout">
        <Card title="المواقع" flush actions={manage && <button className="btn sm primary" onClick={() => setEdit({ name: '', kind: 'project', radius_m: 400 })}><Plus size={14} /> موقع جديد</button>}>
          {!list.length ? <Empty>لا توجد مواقع</Empty> : <div className="tk-list">{list.map((x) => (
            <div key={x.id} className="tk-item" style={{ cursor: 'default' }}>
              <span className="grow"><b>{x.name}</b> <span className="tiny muted">{{ project: 'مشروع', depot: 'مستودع', delivery: 'موقع تسليم', custom: 'مخصص' }[x.kind] || x.kind} · {n(x.radius_m)} م</span>
                <span className="tiny" style={{ display: 'block', color: x.inside_now.length ? 'var(--good)' : 'var(--muted)' }}>{x.inside_now.length ? `داخله الآن: ${x.inside_now.map((i) => i.label).join('، ')}` : 'لا يوجد أصل داخله الآن'}</span></span>
              {manage && <button className="btn sm" onClick={() => setEdit({ ...x })}>تعديل</button>}
            </div>))}</div>}
        </Card>
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <TrackMap height={440} fitKey={list.length} circles={list.map((x) => ({ lat: x.lat, lng: x.lng, radius: x.radius_m, label: x.name, color: x.inside_now.length ? '#079455' : '#1a2bd0' }))} />
        </div>
      </div>
      <Card className="mt" flush title="الدخول والخروج من المواقع" actions={<div className="row" style={{ gap: 6 }}><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <a className="btn sm outline-good" href={`/api/tracking/reports/visits?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={14} /> Excel</a></div>}>
        {!v.data?.length ? <Empty>لا توجد زيارات في الفترة</Empty> : <div className="tscroll"><table className="t"><thead><tr><th>الموقع</th><th>الأصل</th><th>الدخول</th><th>الخروج</th><th>المدة داخله</th><th>الرحلة</th></tr></thead>
          <tbody>{v.data.map((x) => <tr key={x.id}><td><b>{x.geofence_name}</b></td><td>{x.label}<div className="tiny muted">{x.name}</div></td><td className="small">{dt(x.entered_at)}</td><td className="small">{x.exited_at ? dt(x.exited_at) : <Chip tone="good">داخله الآن</Chip>}</td><td className="num">{x.minutes} د</td><td className="small">{x.trip_number || '—'}</td></tr>)}</tbody></table></div>}
      </Card>
      {edit && <Modal wide title={edit.id ? 'تعديل الموقع' : 'موقع جديد'} onClose={() => setEdit(null)} footer={<><button className="btn primary" onClick={save} disabled={!edit.name || edit.lat == null}>حفظ</button><button className="btn" onClick={() => setEdit(null)}>إلغاء</button></>}>
        <div className="grid g4">
          <Field label="الاسم"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="النوع"><select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="project">مشروع</option><option value="depot">مستودع</option><option value="delivery">موقع تسليم</option><option value="custom">مخصص</option></select></Field>
          <Field label="نصف القطر (متر)"><input className="input num" type="number" min="50" max="20000" value={edit.radius_m} onChange={(e) => setEdit({ ...edit, radius_m: e.target.value })} /></Field>
          {org?.branches?.length > 0 && <Field label="الفرع"><select className="input" value={edit.branch_id || ''} onChange={(e) => setEdit({ ...edit, branch_id: e.target.value })}><option value="">كل الفروع</option>{org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
        </div>
        {org?.sites?.length > 0 && <div className="row mb" style={{ flexWrap: 'wrap', gap: 6 }}><span className="small muted">من مواقع المشاريع:</span>{org.sites.filter((s) => s.lat).map((s) => <button key={s.id} type="button" className="btn sm" onClick={() => setEdit({ ...edit, name: edit.name || s.name, lat: s.lat, lng: s.lng, site_id: s.id })}>{s.name}</button>)}</div>}
        <div className="small muted mb">اضغط على الخريطة لتحديد مركز الموقع{edit.lat != null ? ` — المركز: ${Number(edit.lat).toFixed(5)}, ${Number(edit.lng).toFixed(5)}` : ''}</div>
        <TrackMap height={340} cursor="crosshair" fitKey={edit.id || 'new'} onMapClick={(p) => setEdit((x) => ({ ...x, lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }))}
          circles={edit.lat != null ? [{ lat: edit.lat, lng: edit.lng, radius: Number(edit.radius_m) || 400, label: edit.name, color: '#079455' }] : []}
          markers={edit.lat != null ? [{ key: 'c', lat: edit.lat, lng: edit.lng, color: '#079455' }] : list.map((x) => ({ key: x.id, lat: x.lat, lng: x.lng, color: '#98a2b3', title: x.name }))} />
      </Modal>}
    </>
  );
}

/* ---------------- التنبيهات وقواعدها ---------------- */
const RULE_AR = { geofence_enter: 'دخول موقع', geofence_exit: 'خروج من موقع', stale: 'انقطاع التحديث', after_hours: 'حركة خارج أوقات العمل', speeding: 'تجاوز حد السرعة' };
const ROLES = { client: [['client_admin', 'مدير الحساب'], ['project_manager', 'مدير المشروع'], ['fuel_supervisor', 'مشرف الوقود']], carrier: [['carrier_admin', 'مدير الناقل'], ['dispatcher', 'مسؤول الإسناد']] };
function Alerts() {
  const me = useMe();
  const [f, setF] = useState({ type: '', from: today(-7), to: today() });
  const a = useApi('/tracking/alerts?' + qsOf(f), [qsOf(f)]);
  const rules = useApi('/tracking/rules');
  const assets = useApi('/tracking/assets').data || [];
  const org = useApi(me.company.type === 'client' ? '/org' : null).data;
  const [edit, setEdit] = useState(null);
  const manage = canManage(me);
  const ack = async (id) => { try { await api(`/tracking/alerts/${id}/ack`, { method: 'POST' }); a.reload(); } catch (e) { fail(e); } };
  const save = async () => { try { await api('/tracking/rules' + (edit.id ? '/' + edit.id : ''), { method: edit.id ? 'PUT' : 'POST', body: edit }); toast('حُفظت القاعدة'); setEdit(null); rules.reload(); } catch (e) { fail(e); } };
  const roles = ROLES[me.company.type] || ROLES.client;
  return (
    <>
      <div className="filters">
        <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">كل الأنواع</option>{Object.entries(RULE_AR).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <div className="grow" /><a className="btn outline-good" href={`/api/tracking/reports/alerts?${qsOf(f)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={15} /> Excel</a>
      </div>
      <div className="tk-layout wide">
        <Card flush title="التنبيهات">{!a.data?.length ? <Empty>لا توجد تنبيهات</Empty> : <div className="tk-list">{a.data.map((x) => (
          <div key={x.id} className="tk-item" style={{ cursor: 'default', opacity: x.ack_at ? 0.6 : 1 }}>
            <span className="tk-st" style={{ background: { stale: '#98a2b3', speeding: '#d92d20', after_hours: '#dc6803' }[x.type] || '#1a2bd0' }} />
            <span className="grow"><b className="small">{x.type_ar}</b> <span className="tiny muted">{dt(x.at)}</span><span className="small" style={{ display: 'block' }}>{x.message}</span></span>
            {x.ack_at ? <span className="tiny muted">اطّلع {x.ack_by_name}</span> : <button className="btn sm" onClick={() => ack(x.id)}><CheckCircle2 size={13} /> اطلعت</button>}
          </div>))}</div>}</Card>
        <Card title="قواعد التنبيه" flush actions={manage && <button className="btn sm primary" onClick={() => setEdit({ type: 'speeding', scope_type: 'company', params: { limit_kmh: 90 }, cooldown_min: 30, notify_roles: [roles[0][0]], active: true })}><Plus size={14} /> قاعدة</button>}>
          {!rules.data?.length ? <Empty>لا توجد قواعد</Empty> : <div className="tk-list">{rules.data.map((x) => (
            <div key={x.id} className="tk-item" style={{ cursor: 'default', opacity: x.active ? 1 : 0.5 }}>
              <span className="grow"><b className="small">{x.type_ar}</b> <span className="tiny muted">· {x.scope_ar}</span>
                <span className="tiny muted" style={{ display: 'block' }}>{x.type === 'speeding' ? `الحد ${x.params.limit_kmh} كم/س · ` : x.type === 'after_hours' ? `أوقات العمل ${x.params.from}–${x.params.to} · ` : ''}التكرار كل {x.cooldown_min} د · يُبلَّغ: {x.notify_roles.split(',').map((r) => roles.find((y) => y[0] === r)?.[1] || r).join('، ')}</span></span>
              {manage && <button className="btn sm" onClick={() => setEdit({ ...x, notify_roles: x.notify_roles.split(','), active: !!x.active })}>تعديل</button>}
            </div>))}</div>}
        </Card>
      </div>
      {edit && <Modal title="قاعدة تنبيه" onClose={() => setEdit(null)} footer={<><button className="btn primary" onClick={save}>حفظ</button><button className="btn" onClick={() => setEdit(null)}>إلغاء</button></>}>
        <div className="grid g2">
          <Field label="النوع"><select className="input" value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value, params: e.target.value === 'speeding' ? { limit_kmh: 90 } : e.target.value === 'after_hours' ? { from: '05:00', to: '20:00' } : {} })}>{Object.entries(RULE_AR).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="النطاق"><select className="input" value={edit.scope_type} onChange={(e) => setEdit({ ...edit, scope_type: e.target.value, scope_id: '' })}><option value="company">كل الشركة</option>{org?.branches?.length > 0 && <option value="branch">فرع</option>}<option value="asset">أصل محدد</option></select></Field>
          {edit.scope_type === 'branch' && <Field label="الفرع"><select className="input" value={edit.scope_id || ''} onChange={(e) => setEdit({ ...edit, scope_id: e.target.value })}><option value="">اختر</option>{org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
          {edit.scope_type === 'asset' && <Field label="الأصل"><select className="input" value={edit.scope_id || ''} onChange={(e) => setEdit({ ...edit, scope_id: e.target.value })}><option value="">اختر</option>{assets.filter((x) => x.status !== 'off').map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>}
          {edit.type === 'speeding' && <Field label="حد السرعة (كم/س)"><input className="input num" type="number" value={edit.params.limit_kmh || ''} onChange={(e) => setEdit({ ...edit, params: { ...edit.params, limit_kmh: e.target.value } })} /></Field>}
          {edit.type === 'after_hours' && <><Field label="بداية العمل"><input className="input" type="time" value={edit.params.from || ''} onChange={(e) => setEdit({ ...edit, params: { ...edit.params, from: e.target.value } })} /></Field>
            <Field label="نهاية العمل"><input className="input" type="time" value={edit.params.to || ''} onChange={(e) => setEdit({ ...edit, params: { ...edit.params, to: e.target.value } })} /></Field></>}
          <Field label="عدم التكرار خلال (دقيقة)"><input className="input num" type="number" min="0" value={edit.cooldown_min} onChange={(e) => setEdit({ ...edit, cooldown_min: e.target.value })} /></Field>
        </div>
        <div className="small" style={{ fontWeight: 600, margin: '8px 0 4px' }}>يستقبل التنبيه (إشعار داخل المنصة)</div>
        <div className="row" style={{ flexWrap: 'wrap' }}>{roles.map(([k, l]) => <label key={k} className="row small"><input type="checkbox" checked={edit.notify_roles.includes(k)} onChange={(e) => setEdit({ ...edit, notify_roles: e.target.checked ? [...edit.notify_roles, k] : edit.notify_roles.filter((x) => x !== k) })} /> {l}</label>)}</div>
        <label className="row small mt"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> القاعدة مفعّلة</label>
      </Modal>}
    </>
  );
}

/* ---------------- التقارير ---------------- */
const REPORTS = [['routes', 'المسارات'], ['stops', 'التوقفات'], ['visits', 'الدخول والخروج من المواقع'], ['alerts', 'تنبيهات الأجهزة'], ['fuel_match', 'تطابق مواقع التزويد']];
function Reports() {
  const me = useMe();
  const [kind, setKind] = useState('routes');
  const [f, setF] = useState({ target: '', project_id: '', from: today(-1), to: today() });
  const assets = useApi('/tracking/assets').data || [];
  const org = useApi(me.company.type === 'client' ? '/org' : null).data;
  const r = useApi(`/tracking/reports/${kind}?` + qsOf(f), [kind, qsOf(f)]);
  const rows = r.data || [];
  const cols = { routes: [['label', 'الأصل'], ['kind_ar', 'النوع'], ['points', 'نقاط'], ['distance_km', 'المسافة (كم)'], ['moving_min', 'حركة (د)'], ['stopped_min', 'توقف (د)'], ['gaps', 'انقطاعات'], ['status_ar', 'الحالة']],
    stops: [['label', 'الأصل'], ['from', 'البداية', 'dt'], ['to', 'النهاية', 'dt'], ['minutes', 'المدة (د)'], ['place', 'المكان']], visits: [['geofence_name', 'الموقع'], ['label', 'الأصل'], ['entered_at', 'الدخول', 'dt'], ['exited_at', 'الخروج', 'dt'], ['minutes', 'المدة (د)'], ['trip_number', 'الرحلة']],
    alerts: [['at', 'الوقت', 'dt'], ['type_ar', 'النوع'], ['label', 'الأصل'], ['message', 'التنبيه']], fuel_match: [['number', 'العملية'], ['created_at', 'الوقت', 'dt'], ['code', 'المعدة'], ['verification_ar', 'التحقق'], ['status_ar', 'الموقع وقت العملية'], ['diff_min', 'فرق الوقت (د)'], ['distance_m', 'البعد (م)']] }[kind];
  return (
    <>
      <div className="tabs" style={{ marginBottom: 10 }}>{REPORTS.filter(([k]) => k !== 'fuel_match' || me.company.type === 'client').map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}</div>
      <div className="filters">
        <select className="input" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}><option value="">كل الأصول المتتبعة</option>{assets.filter((a) => a.status !== 'off').map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select>
        {org && <select className="input" value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">كل المشاريع</option>{org.projects.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</select>}
        <input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <div className="grow" /><a className="btn outline-good" href={`/api/tracking/reports/${kind}?${qsOf(f)}&format=xlsx&token=${auth.token}`} data-excel={kind}><FileSpreadsheet size={15} /> تحميل Excel</a>
      </div>
      <Card flush>{r.loading ? <Spinner /> : !rows.length ? <Empty>لا توجد بيانات للفلاتر المختارة</Empty> : <div className="tscroll"><table className="t">
        <thead><tr>{cols.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{rows.slice(0, 300).map((x, i) => <tr key={i}>{cols.map(([k, , t]) => <td key={k} className="small">{x[k] == null || x[k] === '' ? '—' : t === 'dt' ? dt(x[k]) : k === 'status_ar' && kind === 'fuel_match' ? <Chip tone={{ match: 'good', review: 'bad', none: 'warn' }[x.status]}>{x[k]}</Chip> : String(x[k])}</td>)}</tr>)}</tbody></table></div>}</Card>
    </>
  );
}

/* ---------------- التفعيل ---------------- */
function Activation() {
  const me = useMe();
  const a = useApi('/tracking/assets'); const reqs = useApi('/tracking/requests');
  const org = useApi(me.company.type === 'client' ? '/org' : null).data;
  const [sel, setSel] = useState({}); const [branch, setBranch] = useState(''); const [note, setNote] = useState('');
  const manage = canManage(me);
  const rows = (a.data || []).filter((x) => !branch || x.branch_id === branch);
  const picked = Object.keys(sel).filter((k) => sel[k]);
  const send = async () => { try { const r = await api('/tracking/requests', { method: 'POST', body: { targets: picked, branch_id: branch || null, note } }); toast(`أُرسل طلب التفعيل ${r.no}`); setSel({}); setNote(''); a.reload(); reqs.reload(); } catch (e) { fail(e); } };
  const RT = { pending: 'warn', in_progress: 'info', active: 'good', rejected: 'bad', cancelled: '' };
  return (
    <>
      <Alert tone="info">التتبع إضافة اختيارية: فعّله للأصول التي تريد متابعتها فقط. الأصول غير المتتبعة تبقى تعمل كالمعتاد في الوقود والرحلات وQR وNFC.</Alert>
      <Card className="mt" title="حالة التتبع لأصولك" flush actions={manage && <div className="row" style={{ gap: 6 }}>
        {org?.branches?.length > 0 && <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)}><option value="">كل الفروع</option>{org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        <button className="btn primary sm" disabled={!picked.length} onClick={send} data-request><Satellite size={14} /> طلب تفعيل التتبع ({picked.length})</button></div>}>
        {manage && picked.length > 0 && <div style={{ padding: '10px 14px' }}><input className="input" placeholder="ملاحظة للطلب (اختياري): مثل مكان تركيب الجهاز" value={note} onChange={(e) => setNote(e.target.value)} /></div>}
        {!a.data ? <Spinner /> : <div className="tscroll"><table className="t"><thead><tr>{manage && <th style={{ width: 32 }} />}<th>الأصل</th><th>النوع</th><th>الفرع / المشروع</th><th>حالة التتبع</th><th>آخر اتصال</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.key} data-asset={x.key}>
            {manage && <td>{x.status === 'off' && <input type="checkbox" checked={!!sel[x.key]} onChange={(e) => setSel({ ...sel, [x.key]: e.target.checked })} />}</td>}
            <td><b>{x.label}</b><div className="tiny muted">{x.name}</div></td><td className="small">{x.kind_ar}</td><td className="small">{x.branch_name || '—'}<div className="tiny muted">{x.project_code}</div></td>
            <td><Chip tone={TONE[x.status]}>{x.status_ar}</Chip>{x.request_no && <div className="tiny muted">طلب {x.request_no}</div>}{x.note && <div className="tiny muted">{x.note}</div>}</td>
            <td className="small">{x.last_contact_at ? ago(x.last_contact_at) : '—'}</td></tr>)}</tbody></table></div>}
      </Card>
      <Card className="mt" title="طلبات التفعيل" flush>{!reqs.data?.length ? <Empty>لا توجد طلبات</Empty> : <div className="tscroll"><table className="t"><thead><tr><th>الطلب</th><th>الأصول</th><th>الحالة</th><th>التاريخ</th></tr></thead>
        <tbody>{reqs.data.map((r) => <tr key={r.id} data-req={r.no}><td><b className="num">{r.no}</b><div className="tiny muted">{r.requested_by_name}{r.branch_name ? ` · ${r.branch_name}` : ''}</div></td>
          <td className="small">{r.targets.map((t) => <span key={t.key} style={{ marginInlineEnd: 6 }}>{t.label}{t.linked ? ' ✓' : ''}</span>)}<div className="tiny muted">مربوط {r.linked_count} من {r.targets.length}</div></td>
          <td><Chip tone={RT[r.status]}>{r.status_ar}</Chip>{r.decision_note && <div className="tiny muted">{r.decision_note}</div>}</td><td className="small">{dt(r.created_at)}</td></tr>)}</tbody></table></div>}</Card>
    </>
  );
}

/* ================================================================== */
/* داخل صفحة الرحلة: الصهريج خلال الرحلة                                */
/* ================================================================== */
export function TripTrack({ id }) {
  const r = useApi('/tracking/trips/' + id, [id]);
  useEffect(() => { if (!r.data?.live) return; const t = setInterval(() => r.reload(), 20000); return () => clearInterval(t); }, [r.data?.live]);
  const d = r.data;
  if (!d) return null;
  if (!d.enabled) return <Card title="تتبع الصهريج" icon={<Satellite size={17} color="var(--brand)" />}><div className="small muted">{d.reason}.</div></Card>;
  const pts = d.points || [];
  return (
    <Card title="تتبع الصهريج خلال الرحلة" icon={<Satellite size={17} color="var(--brand)" />} actions={<Chip tone={d.live ? TONE[d.status] : ''}>{d.status_ar}</Chip>}>
      <div className="row mb" style={{ flexWrap: 'wrap', gap: 14 }}>
        <span className="small"><Clock size={13} /> آخر موقع: <b>{d.last ? `${dt(d.last.measured_at)} (${ago(d.last.measured_at)})` : 'لا يوجد'}</b></span>
        {d.live && d.last_contact_at && <span className="small">آخر اتصال: <b>{ago(d.last_contact_at)}</b></span>}
        {d.last?.speed_kmh != null && d.live && <span className="small"><Gauge size={13} /> {Math.round(d.last.speed_kmh)} كم/س</span>}
        {d.distance_km != null && <span className="small"><Route size={13} /> {n(d.distance_km, 1)} كم خلال الرحلة</span>}
      </div>
      <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }}>
        <TrackMap height={340} fitKey={id + ':' + (pts.length > 0)} paths={[{ points: pts.map((p) => [p.lat, p.lng]), color: '#1a2bd0' }]}
          circles={(d.fences || []).map((g) => ({ lat: g.lat, lng: g.lng, radius: g.radius_m, label: `${g.role === 'loading' ? 'التحميل' : 'التسليم'}: ${g.name}`, color: g.role === 'loading' ? '#dc6803' : '#079455' }))}
          markers={d.last ? [{ key: 'tk', lat: d.last.lat, lng: d.last.lng, color: d.live ? STATUS_COLOR[d.status] : '#667085', label: 'الصهريج', moving: (d.last.speed_kmh || 0) > 3, heading: d.last.heading, selected: true }] : []} />
      </div>
      {d.events?.length > 0 && <div className="mt">{d.events.map((e, i) => <div key={i} className="small" style={{ marginBottom: 4 }} data-geo-event><MapPinned size={13} color="var(--brand)" /> <b>{hm(e.captured_at)}</b> — {e.note}</div>)}</div>}
      <div className="tiny muted mt">تأكيد الاستلام والتوثيق بالصور يبقيان ضمن إجراءات الرحلة.</div>
    </Card>
  );
}

/* ================================================================== */
/* داخل صفحة المعدة                                                    */
/* ================================================================== */
export function AssetTrack({ type = 'asset', id }) {
  const r = useApi(`/tracking/targets/${type}/${id}`, [id]);
  const d = r.data; if (!d) return null;
  const f = d.last_fix;
  return (
    <Card title="التتبع" icon={<Satellite size={17} color="var(--brand)" />} actions={<Chip tone={TONE[d.status]}>{d.status_ar}</Chip>}>
      {d.status === 'off' ? <div className="small muted">التتبع غير مفعّل لهذا الأصل. <a href="/tracking/activation" onClick={(e) => { e.preventDefault(); navigate('/tracking/activation'); }}>طلب تفعيل التتبع</a></div> : <>
        <div className="row mb" style={{ flexWrap: 'wrap', gap: 14 }}>
          <span className="small">{d.status === 'stale' ? 'آخر موقع معروف' : 'آخر موقع'}: <b>{f ? `${dt(f.measured_at)} (${ago(f.measured_at)})` : 'لا يوجد'}</b></span>
          <span className="small">آخر اتصال: <b>{d.last_contact_at ? ago(d.last_contact_at) : '—'}</b></span>
          {f?.engine_hours != null && <span className="small">ساعات التشغيل: <b className="num">{n(f.engine_hours, 1)}</b></span>}
        </div>
        {f && <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }}><TrackMap height={220} fitKey={id} paths={[{ points: d.recent.map((p) => [p.lat, p.lng]), color: '#1a2bd0' }]}
          circles={d.site_lat ? [{ lat: d.site_lat, lng: d.site_lng, radius: 400, label: d.site_name, color: '#6172f3', dashed: true }] : []}
          markers={[{ key: 'a', lat: f.lat, lng: f.lng, color: STATUS_COLOR[d.status], label: d.label, selected: true }]} /></div>}
        <button className="btn sm mt" onClick={() => navigate(`/tracking/history?target=${type}:${id}`)}><History size={14} /> سجل المسار</button>
      </>}
    </Card>
  );
}
