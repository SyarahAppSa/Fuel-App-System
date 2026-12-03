// الأدمن: «أجهزة التتبع» — الأجهزة وربطها بالأصول، طلبات التفعيل، والمزوّدون (نقاط الاستقبال)
import React, { useState } from 'react';
import { Satellite, Plus, Link2, Unlink, RefreshCw, Pause, Play, KeyRound, Copy } from 'lucide-react';
import { api, useApi, dt, fail, toast } from '../lib.js';
import { Card, Chip, Spinner, Empty, Alert, Field, Modal } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';

const DS = { online: ['good', 'متصل'], stale: ['', 'منقطع التحديث'], waiting: ['warn', 'بانتظار أول إشارة'], unlinked: ['', 'غير مربوط'] };
const ago = (iso) => { if (!iso) return '—'; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'الآن' : m < 60 ? `قبل ${m} د` : m < 1440 ? `قبل ${Math.round(m / 60)} س` : `قبل ${Math.round(m / 1440)} يوم`; };

function LinkModal({ dev, preset, onClose, onDone }) {
  const companies = (useApi('/admin/companies?type=client').data || []).filter((c) => c.type !== 'supplier');
  const [cid, setCid] = useState(preset?.company_id || ''); const [target, setTarget] = useState(preset?.target || ''); const [devId, setDevId] = useState(dev?.id || '');
  const all = useApi('/admin/tracking').data;
  const targets = useApi(cid ? '/admin/tracking/targets?company_id=' + cid : null, [cid]).data || [];
  const save = async () => { const [target_type, target_id] = target.split(':'); try { await api(`/admin/tracking/devices/${devId}/link`, { method: 'POST', body: { target_type, target_id } }); toast('رُبط الجهاز — التتبع مفعّل'); onDone(); } catch (e) { fail(e); } };
  return (
    <Modal title="ربط جهاز بأصل" onClose={onClose} footer={<><button className="btn primary" disabled={!devId || !target} onClick={save} data-link-save>ربط</button><button className="btn" onClick={onClose}>إلغاء</button></>}>
      <div className="stack">
        {!dev && <Field label="الجهاز"><select className="input" value={devId} onChange={(e) => setDevId(e.target.value)} data-device-select><option value="">اختر جهازًا غير مربوط</option>{(all?.devices || []).filter((d) => !d.link).map((d) => <option key={d.id} value={d.id}>{d.serial} — {d.model || d.provider}</option>)}</select></Field>}
        <Field label="الشركة"><select className="input" value={cid} onChange={(e) => { setCid(e.target.value); setTarget(''); }} data-company-select><option value="">اختر الشركة</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name_ar} ({c.type_ar})</option>)}</select></Field>
        {cid && <Field label="الأصل"><select className="input" value={target} onChange={(e) => setTarget(e.target.value)} data-target-select><option value="">اختر</option>{targets.map((t) => <option key={t.key} value={t.key}>{t.label} — {t.kind_ar} ({t.status_ar})</option>)}</select></Field>}
        <div className="tiny muted">الربط يبدأ من الآن. إن كان الأصل مربوطًا بجهاز آخر يُغلق ربطه السابق وتبقى قراءاته القديمة منسوبة للأصل الصحيح.</div>
      </div>
    </Modal>
  );
}

export function TrackingAdmin() {
  const me = useMe();
  const r = useApi('/admin/tracking');
  const [tab, setTab] = useState('devices'); const [modal, setModal] = useState(null); const [secret, setSecret] = useState(null);
  const write = can(me, 'platform.manage', 'platform.admin');
  const act = async (path, body, msg) => { try { await api(path, { method: 'POST', body }); toast(msg); r.reload(); } catch (e) { fail(e); } };
  if (!r.data) return <Spinner />;
  const { devices, requests, providers } = r.data;
  const create = async (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); try { await api('/admin/tracking/devices', { method: 'POST', body: b }); toast('أُضيف الجهاز'); setModal(null); r.reload(); } catch (err) { fail(err); } };
  const stale = async (d) => { const v = prompt('مهلة اعتبار التحديث متأخرًا (دقيقة) لهذا الجهاز', d.stale_after_min); if (v) { try { await api('/admin/tracking/devices/' + d.id, { method: 'PUT', body: { stale_after_min: v } }); r.reload(); } catch (e) { fail(e); } } };
  return (
    <>
      <Title sub="الأجهزة وربطها بالأصول، آخر اتصال وآخر موقع، طلبات التفعيل، ونقاط استقبال المزوّدين">أجهزة التتبع</Title>
      <div className="mb"><StatBar icon={Satellite} items={[['الأجهزة', devices.length], ['متصل', devices.filter((d) => d.status === 'online').length], ['منقطع', devices.filter((d) => d.status === 'stale').length], ['غير مربوط', devices.filter((d) => !d.link).length], ['طلبات جديدة', requests.filter((x) => x.status === 'pending').length]]} /></div>
      <div className="tabs">{[['devices', 'الأجهزة'], ['requests', `طلبات التفعيل (${requests.filter((x) => ['pending', 'in_progress'].includes(x.status)).length})`], ['providers', 'المزوّدون ونقاط الاستقبال']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'devices' && <Card flush actions={write && <><button className="btn sm" onClick={() => setModal({ kind: 'link' })}><Link2 size={14} /> ربط جهاز</button><button className="btn sm primary" onClick={() => setModal({ kind: 'add' })}><Plus size={14} /> إضافة جهاز</button></>} title="الأجهزة">
        {!devices.length ? <Empty>لا توجد أجهزة</Empty> : <div className="tscroll"><table className="t">
          <thead><tr><th>الجهاز</th><th>المزوّد / الموديل</th><th>الأصل المرتبط</th><th>التركيب</th><th>آخر اتصال</th><th>آخر موقع مستلم</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{devices.map((d) => <tr key={d.id} data-device={d.serial}>
            <td><b className="num">{d.serial}</b><div className="tiny muted">{d.label}</div></td>
            <td className="small">{providers.find((p) => p.key === d.provider)?.name || d.provider}<div className="tiny muted">{d.model}</div></td>
            <td className="small">{d.link ? <><b>{d.link.label}</b> <span className="muted">{d.link.kind_ar}</span><div className="tiny muted">{d.link.company_name} · منذ {dt(d.link.linked_from)}</div></> : <span className="muted">—</span>}
              {d.history.length > (d.link ? 1 : 0) && <div className="tiny muted">سابقًا: {d.history.filter((h) => h.linked_to).map((h) => h.label).join('، ')}</div>}</td>
            <td className="small">{d.installed_at || '—'}</td>
            <td className="small">{d.last_contact_at ? ago(d.last_contact_at) : '—'}{d.extra?.battery_pct != null && <div className="tiny muted">بطارية {Math.round(d.extra.battery_pct)}٪</div>}</td>
            <td className="small">{d.last_fix_at ? <>{ago(d.last_fix_at)}<div className="tiny muted num ltr">{d.last_lat?.toFixed(4)}, {d.last_lng?.toFixed(4)}</div></> : '—'}</td>
            <td><Chip tone={DS[d.status][0]}>{DS[d.status][1]}</Chip><div className="tiny muted"><button className="as-link" onClick={() => write && stale(d)}>المهلة {d.stale_after_min} د</button></div>{d.sim && <div className="tiny" style={{ color: '#b54708' }}>محاكاة{d.sim.paused ? ' — موقوفة' : ''}</div>}</td>
            <td>{write && <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              {!d.link && <button className="btn sm" onClick={() => setModal({ kind: 'link', dev: d })}><Link2 size={13} /> ربط</button>}
              {d.link && <button className="btn sm" title="إيقاف الربط" onClick={() => { const reason = prompt('سبب إيقاف الربط'); if (reason) act(`/admin/tracking/devices/${d.id}/unlink`, { reason }, 'أُوقف الربط'); }}><Unlink size={13} /></button>}
              {d.link && <button className="btn sm" title="استبدال الجهاز" onClick={() => setModal({ kind: 'replace', dev: d })}><RefreshCw size={13} /></button>}
              {d.sim && d.link && <button className="btn sm" title={d.sim.paused ? 'استئناف الإرسال' : 'إيقاف الإرسال'} onClick={() => act(`/admin/tracking/devices/${d.id}/sim`, { paused: !d.sim.paused }, d.sim.paused ? 'استُؤنف الإرسال' : 'أُوقف إرسال الجهاز')} data-sim-toggle>{d.sim.paused ? <Play size={13} /> : <Pause size={13} />}</button>}
            </div>}</td></tr>)}</tbody></table></div>}
      </Card>}
      {tab === 'requests' && <Card flush title="طلبات التفعيل">{!requests.length ? <Empty>لا توجد طلبات</Empty> : <div className="tscroll"><table className="t">
        <thead><tr><th>الطلب</th><th>الشركة / الفرع</th><th>الأصول</th><th>الحالة</th><th></th></tr></thead>
        <tbody>{requests.map((x) => <tr key={x.id} data-request={x.no}>
          <td><b className="num">{x.no}</b><div className="tiny muted">{dt(x.created_at)} · {x.requested_by_name}</div>{x.note && <div className="tiny">{x.note}</div>}</td>
          <td className="small">{x.company_name}<div className="tiny muted">{x.branch_name || 'كل الفروع'}</div></td>
          <td className="small">{x.targets.map((t) => <div key={t.key}>{t.label} <span className="muted">{t.kind_ar}</span> {t.linked ? <Chip tone="good">مربوط</Chip> : write && ['pending', 'in_progress'].includes(x.status) && <button className="btn sm" onClick={() => setModal({ kind: 'link', preset: { company_id: x.company_id, target: t.key } })} data-link-target={t.key}><Link2 size={12} /> ربط جهاز</button>}</div>)}</td>
          <td><Chip tone={{ pending: 'warn', in_progress: 'info', active: 'good', rejected: 'bad' }[x.status]}>{x.status_ar}</Chip></td>
          <td>{write && x.status === 'pending' && <div className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => act(`/admin/tracking/requests/${x.id}/decide`, { status: 'in_progress', note: 'جارٍ تجهيز وتركيب الأجهزة' }, 'تم')}>قيد التركيب</button>
            <button className="btn sm" onClick={() => { const note = prompt('سبب الرفض'); if (note) act(`/admin/tracking/requests/${x.id}/decide`, { status: 'rejected', note }, 'رُفض'); }}>رفض</button></div>}</td></tr>)}</tbody></table></div>}</Card>}
      {tab === 'providers' && <div className="stack">
        <Alert tone="info">كل مزوّد يرسل لنقطة الاستقبال الخاصة به (Webhook أو API). التحقق بأحد أمرين: ترويسة <b className="ltr">X-FuelApp-Signature: sha256=HMAC(السر، جسم الطلب)</b> أو <b className="ltr">Authorization: Bearer السر</b>. القراءات المكررة تُتجاهل، والمتأخرة تُحفظ في مكانها دون أن تستبدل موقعًا أحدث.</Alert>
        <Card flush title="المزوّدون"><div className="tscroll"><table className="t"><thead><tr><th>المزوّد</th><th>نقطة الاستقبال</th><th>السر</th><th>آخر استلام</th><th>مقبول / مرفوض</th><th></th></tr></thead>
          <tbody>{providers.map((p) => <tr key={p.key}><td><b>{p.name}</b><div className="tiny muted">{p.note}</div></td><td className="small num ltr">POST {location.origin}{p.endpoint}</td><td className="small num ltr">{p.secret_hint}</td>
            <td className="small">{p.last_seen_at ? ago(p.last_seen_at) : '—'}</td><td className="small num">{p.received} / {p.rejected}</td>
            <td>{can(me, 'platform.admin') && <button className="btn sm" onClick={async () => { if (!confirm('إصدار سر جديد؟ يتوقف السر الحالي فورًا.')) return; try { setSecret(await api(`/admin/tracking/providers/${p.key}/rotate`, { method: 'POST' })); r.reload(); } catch (e) { fail(e); } }}><KeyRound size={13} /> سر جديد</button>}</td></tr>)}</tbody></table></div></Card>
      </div>}
      {modal?.kind === 'add' && <Modal title="إضافة جهاز تتبع" onClose={() => setModal(null)}><form className="stack" onSubmit={create}>
        <div className="grid g2"><Field label="المزوّد"><select name="provider" className="input" required>{providers.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></Field><Field label="الموديل"><input name="model" className="input" placeholder="مثل Teltonika FMC130" /></Field></div>
        <div className="grid g2"><Field label="الرقم التسلسلي أو معرّف الجهاز (IMEI)"><input name="serial" className="input ltr" required /></Field><Field label="وصف"><input name="label" className="input" /></Field></div>
        <div className="grid g2"><Field label="تاريخ التركيب"><input name="installed_at" type="date" className="input" /></Field><Field label="مهلة اعتبار التحديث متأخرًا (دقيقة)" hint="الصهريج المتحرك 10 · المعدة الثابتة 60–120"><input name="stale_after_min" type="number" min="1" className="input" defaultValue="15" /></Field></div>
        <button className="btn primary">إضافة</button></form></Modal>}
      {modal?.kind === 'link' && <LinkModal dev={modal.dev} preset={modal.preset} onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
      {modal?.kind === 'replace' && <Modal title={`استبدال الجهاز ${modal.dev.serial}`} onClose={() => setModal(null)}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); act(`/admin/tracking/devices/${modal.dev.id}/replace`, b, 'استُبدل الجهاز'); setModal(null); }}>
          <Field label="الجهاز الجديد"><select name="new_device_id" className="input" required>{devices.filter((d) => !d.link).map((d) => <option key={d.id} value={d.id}>{d.serial} — {d.model || d.provider}</option>)}</select></Field>
          <Field label="السبب"><input name="reason" className="input" defaultValue="عطل في الجهاز" required /></Field>
          <div className="tiny muted">الجهاز الجديد يتولى {modal.dev.link.label} من الآن، وتبقى قراءات الجهاز القديم في سجل الأصل.</div>
          <button className="btn primary">استبدال</button></form></Modal>}
      {secret && <Modal title={`السر الجديد — ${secret.key}`} onClose={() => setSecret(null)}><Alert tone="warn">انسخه الآن وأدخله في إعدادات المزوّد؛ لن يظهر مرة أخرى.</Alert>
        <div className="row mt"><code className="ltr num" style={{ wordBreak: 'break-all' }}>{secret.secret}</code><button className="btn sm" onClick={() => navigator.clipboard?.writeText(secret.secret).then(() => toast('نُسخ'))}><Copy size={13} /></button></div></Modal>}
    </>
  );
}
