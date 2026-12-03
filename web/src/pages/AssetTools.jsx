// إضافة المعدات من Excel، رموز QR للمعدات والخزانات، صفحة المسح، وأرصدة المعدات
import React, { useState } from 'react';
import { Download, Upload, FileSpreadsheet, QrCode, Printer, Ban, RefreshCw, Fuel, ExternalLink, Wallet, Pencil, History, AlertTriangle } from 'lucide-react';
import { api, useApi, navigate, liters, n, dt, fail, toast, auth, PRODUCTS, CATEGORY, today } from '../lib.js';
import { Card, Chip, Spinner, Empty, Modal, Field, Alert } from '../ui.jsx';
import { Title, useMe, can, allow, exportKeys } from '../ctx.jsx';
import { StatBar } from './Lists.jsx';

const qsOf = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();

/** زر تحميل Excel لتقرير بنفس الفلاتر الحالية (كل السجلات) */
export function ExcelLink({ path, f = {}, label = 'تحميل Excel', sm }) {
  const me = useMe();
  const qs = qsOf(f);
  if (!allow(me, ...exportKeys(path))) return null;
  return <a className={'btn outline-good' + (sm ? ' sm' : '')} href={`/api${path}?${qs}${qs ? '&' : ''}token=${auth.token}`}><FileSpreadsheet size={sm ? 14 : 16} /> {label}</a>;
}

/** تنزيل ملف من طلب POST (ملفات الصفوف المرفوضة) */
async function downloadPost(path, body, filename) {
  const r = await fetch('/api' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'تعذر التنزيل');
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = filename; a.click();
}

/** فلتر الفرع والمشروع حسب صلاحية المستخدم */
export function BranchProjectFilter({ f, setF, org, me, project = true }) {
  const projects = (org?.projects || []).filter((p) => !f.branch_id || p.branch_id === f.branch_id);
  return <>
    {!me.scope_branch_id && !me.scope_project_id && (org?.branches || []).length > 0 && <select className="input" value={f.branch_id || ''} onChange={(e) => setF({ ...f, branch_id: e.target.value, project_id: '' })}><option value="">كل الفروع</option>{org.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
    {project && !me.scope_project_id && <select className="input" value={f.project_id || ''} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">كل المشاريع</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>}
  </>;
}

/* ================================================================== */
/* ١) استيراد المعدات من Excel                                          */
/* ================================================================== */
export function EquipmentImport({ onClose, onDone }) {
  const [file, setFile] = useState(null); const [chk, setChk] = useState(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  const [tab, setTab] = useState('all'); const [upd, setUpd] = useState({}); const [confirmUpd, setConfirmUpd] = useState(false); const [updated, setUpdated] = useState(null);
  const check = async () => { if (!file) return; setBusy(true); try { const fd = new FormData(); fd.append('file', file); setChk(await api('/assets/import/check', { method: 'POST', form: fd })); setDone(null); setUpdated(null); setUpd({}); } catch (e) { fail(e); } finally { setBusy(false); } };
  const commit = async () => { setBusy(true); try { const r = await api('/assets/import/commit', { method: 'POST', body: { rows: chk.raw } }); setDone(r); toast(`أُضيفت ${r.created.length} معدة`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const update = async () => { setBusy(true); try { const r = await api('/assets/import/update', { method: 'POST', body: { rows: chk.raw, codes: Object.keys(upd).filter((k) => upd[k]), confirm: true } }); setUpdated(r.updated); toast(`حُدّثت ${r.updated.length} معدة`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const ST = { new: ['good', 'جاهز للإضافة'], duplicate: ['warn', 'رقم مكرر — موجود مسبقًا'], error: ['bad', 'يحتاج تصحيح'] };
  const rows = chk ? chk.rows.filter((r) => tab === 'all' || r.status === tab) : [];
  const dups = chk ? chk.rows.filter((r) => r.status === 'duplicate' && r.changes?.length) : [];
  return (
    <Modal title="استيراد المعدات من Excel" wide onClose={onClose}>
      <div className="stack">
        <div className="steps3"><span className="on">١ نزّل النموذج</span><span className={file ? 'on' : ''}>٢ ارفع الملف وراجع المعاينة</span><span className={done ? 'on' : ''}>٣ اعتمد السجلات الصحيحة</span></div>
        <div className="row"><a className="btn" href={`/api/assets/import/template.xlsx?token=${auth.token}`}><Download size={15} /> تحميل نموذج Excel</a>
          <span className="small muted">الأعمدة الحمراء وعليها * إلزامية. ورقة «القيم المتاحة» فيها الفروع والمشاريع والمواقع كما في المنصة.</span></div>
        <label className="scan" style={{ display: 'block', cursor: 'pointer', padding: 18 }}><Upload size={26} color="var(--brand)" />
          <div style={{ fontWeight: 600, margin: '6px 0' }}>{file ? file.name : 'اختر ملف المعدات (.xlsx)'}</div>
          <input type="file" accept=".xlsx,.csv" hidden onChange={(e) => { setFile(e.target.files[0] || null); setChk(null); setDone(null); }} /></label>
        {!chk && <button className="btn primary" disabled={!file || busy} onClick={check}>{busy ? 'جارٍ الفحص…' : 'معاينة الملف'}</button>}
        {chk && <>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {[['all', `كل الصفوف ${chk.summary.total}`, ''], ['new', `جاهزة ${chk.summary.new}`, 'good'], ['duplicate', `أرقام مكررة ${chk.summary.duplicate}`, 'warn'], ['error', `تحتاج تصحيح ${chk.summary.error}`, 'bad']].map(([k, l, tone]) =>
              <button key={k} className={'btn sm' + (tab === k ? ' primary' : '')} onClick={() => setTab(k)}><Chip tone={tab === k ? '' : tone}>{l}</Chip></button>)}
          </div>
          <div className="tscroll" style={{ maxHeight: 340 }}><table className="t">
            <thead><tr><th>الصف</th><th>رقم المعدة</th><th>الاسم</th><th>النوع</th><th>المشروع / الموقع</th><th>الوقود</th><th>السعة</th><th>النتيجة</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.row}>
              <td className="num">{r.row}</td><td><b>{r.data.code || '—'}</b><div className="tiny muted">{r.data.plate_or_serial}</div></td><td>{r.data.name || '—'}</td><td className="small">{r.data.category_ar || '—'}</td>
              <td className="small">{r.data.project_code || '—'}<div className="tiny muted">{r.data.branch}{r.data.site_name ? ' · ' + r.data.site_name : ''}</div></td>
              <td className="small">{r.data.fuel_ar || '—'}</td><td className="num small">{r.data.tank_capacity_liters ? n(r.data.tank_capacity_liters) : '—'}</td>
              <td><Chip tone={ST[r.status][0]}>{ST[r.status][1]}</Chip>
                {r.errors.map((e) => <div key={e} className="tiny" style={{ color: 'var(--bad)' }}>{e}</div>)}
                {r.status === 'duplicate' && (r.changes?.length ? <div className="tiny muted">{r.changes.length} حقل مختلف عن المسجل</div> : <div className="tiny muted">مطابق للمسجل</div>)}</td>
            </tr>)}</tbody></table></div>
          {done ? <Alert tone="good">أُضيفت <b>{done.created.length}</b> معدة جديدة. لم تُضف {done.duplicate} مكررة و{done.error} صفًا يحتاج تصحيحًا.</Alert>
            : <Alert tone="info">عند الاعتماد تُضاف <b>{chk.summary.new}</b> معدة جديدة فقط. الأرقام المكررة لا تُضاف ولا تُعدّل، والصفوف الخاطئة تُستبعد.</Alert>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => { setChk(null); setFile(null); }}>ملف آخر</button>
            {chk.summary.error > 0 && <button className="btn outline-good" onClick={() => downloadPost('/assets/import/rejected.xlsx', { rows: chk.raw }, 'معدات-تحتاج-تصحيح.xlsx').catch(fail)}><FileSpreadsheet size={15} /> تحميل الصفوف المرفوضة Excel</button>}
            <div className="grow" />
            {!done && <button className="btn primary" disabled={!chk.summary.new || busy} onClick={commit}>اعتماد {chk.summary.new} معدة صحيحة</button>}
          </div>
          {dups.length > 0 && <Card title="تحديث بيانات المعدات المكررة (إجراء منفصل)" icon={<AlertTriangle size={17} color="var(--warn)" />}>
            <div className="small muted mb">هذه أرقام موجودة مسبقًا وبياناتها في الملف تختلف عن المسجل. اختر ما تريد تحديثه ثم أكّد صراحة.</div>
            {dups.map((r) => <label key={r.row} className="row small" style={{ alignItems: 'flex-start', marginBottom: 8 }}>
              <input type="checkbox" checked={!!upd[r.data.code]} onChange={(e) => setUpd({ ...upd, [r.data.code]: e.target.checked })} />
              <div><b>{r.data.code}</b> (الصف {r.row}){r.changes.map((c) => <div key={c.field} className="tiny">{c.field}: <s className="muted">{c.from ?? '—'}</s> ← <b>{c.to ?? '—'}</b></div>)}</div></label>)}
            {updated ? <Alert tone="good">حُدّثت {updated.length} معدة وسُجل التغيير في سجل التدقيق.</Alert> : <>
              <label className="row small"><input type="checkbox" checked={confirmUpd} onChange={(e) => setConfirmUpd(e.target.checked)} /> أؤكد تحديث بيانات المعدات المحددة بالقيم الجديدة</label>
              <button className="btn mt" disabled={!confirmUpd || !Object.values(upd).some(Boolean) || busy} onClick={update}>تحديث المعدات المحددة</button></>}
          </Card>}
        </>}
      </div>
    </Modal>
  );
}

/* ================================================================== */
/* ٢) رموز QR                                                          */
/* ================================================================== */
const KIND_AR = { asset: 'معدة', tank: 'خزان' };
export const openLabels = (items) => window.open(`/api/qr/labels?items=${items.map((i) => `${i.kind}:${i.id}`).join(',')}&token=${auth.token}`, '_blank');

/** لوحة QR في صفحة المعدة أو الخزان */
export function QrPanel({ kind, id }) {
  const me = useMe();
  const r = useApi(`/qr/${kind}/${id}`, [kind, id]);
  const [dis, setDis] = useState(false); const [reason, setReason] = useState('');
  const manage = can(me, 'asset.manage', 'inventory.manage') && allow(me, 'qrnfc.issue');
  const canReplace = can(me, 'asset.manage', 'inventory.manage') && allow(me, 'qrnfc.replace');
  if (!r.data) return null;
  const cur = r.data.history.find((x) => x.status === 'active');
  const issue = async () => { try { await api('/qr/issue', { method: 'POST', body: { items: [{ kind, id }] } }); toast('صدر رمز QR'); r.reload(); } catch (e) { fail(e); } };
  const disable = async () => { try { await api(`/qr/${kind}/${id}/disable`, { method: 'POST', body: { reason } }); toast('عُطّل الرمز القديم وصدر رمز جديد'); setDis(false); setReason(''); r.reload(); } catch (e) { fail(e); } };
  return (
    <Card title={`رمز QR لل${KIND_AR[kind]}`} icon={<QrCode size={17} color="var(--brand)" />}>
      {cur ? <div className="stack" style={{ gap: 8 }}>
        <div className="row"><Chip tone="good">نشط</Chip><span className="small muted">صدر {dt(cur.issued_at)} · طُبع {cur.prints} مرة{cur.last_printed_at ? ` · آخرها ${dt(cur.last_printed_at)}` : ''}</span></div>
        {manage && <div className="row no-print" style={{ flexWrap: 'wrap' }}>
          <button className="btn sm primary" onClick={() => { openLabels([{ kind, id }]); setTimeout(r.reload, 1500); }}><Printer size={14} /> {cur.prints ? 'إعادة طباعة' : 'طباعة الملصق'}</button>
          {canReplace && <button className="btn sm" onClick={() => setDis(true)}><Ban size={14} /> تعطيل وإصدار رمز جديد</button>}</div>}
      </div> : <div className="stack" style={{ gap: 8 }}><div className="small muted">لم يصدر رمز QR بعد.</div>
        {manage && <button className="btn sm primary" onClick={issue}><QrCode size={14} /> إصدار QR</button>}</div>}
      {r.data.history.filter((x) => x.status === 'disabled').map((x) => <div key={x.id} className="tiny muted" style={{ marginTop: 6 }}>رمز معطّل {dt(x.disabled_at)} — {x.disable_reason} ({x.disabled_by_name})</div>)}
      {dis && <Modal title="تعطيل رمز QR وإصدار بديل" onClose={() => setDis(false)} footer={<><button className="btn danger" disabled={!reason} onClick={disable}>تعطيل وإصدار</button><button className="btn" onClick={() => setDis(false)}>إلغاء</button></>}>
        <Alert tone="warn">الملصق الحالي يتوقف فورًا ولن يفتح السجل ولن يُقبل في التزويد. اطبع الملصق الجديد وألصقه مكانه.</Alert>
        <Field label="السبب"><select className="input" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">اختر</option>{['الملصق تالف', 'الملصق مفقود', 'اشتباه في نسخ الملصق', 'نُقلت المعدة'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      </Modal>}
    </Card>
  );
}

/** مركز QR: إصدار وطباعة جماعية للمعدات والخزانات */
export function QrCenter() {
  const me = useMe();
  const [f, setF] = useState({ kind: 'asset', q: '', project_id: '' });
  const r = useApi('/qr?' + qsOf(f), [qsOf(f)]);
  const org = useApi('/org').data;
  const [sel, setSel] = useState({});
  const rows = r.data || [];
  const picked = rows.filter((x) => sel[x.kind + x.id]);
  const all = rows.length > 0 && picked.length === rows.length;
  const printSel = async () => { try { await api('/qr/issue', { method: 'POST', body: { items: picked.map((x) => ({ kind: x.kind, id: x.id })) } }); openLabels(picked); setTimeout(r.reload, 1500); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub="رمز لكل معدة وخزان يفتح سجله عند المسح بالجوال">رموز QR للمعدات والخزانات</Title>
      <div className="filters">
        <div className="tabs" style={{ marginBottom: 0, borderBottom: 0 }}>{['asset', 'tank'].map((k) => <button key={k} className={f.kind === k ? 'on' : ''} onClick={() => { setF({ ...f, kind: k }); setSel({}); }}>{k === 'asset' ? 'المعدات' : 'الخزانات'}</button>)}</div>
        <input className="input" placeholder="بحث بالرقم أو الاسم" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        {!me.scope_project_id && <select className="input" value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}><option value="">كل المشاريع</option>{org?.projects.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>}
        <div className="grow" />
        {can(me, 'asset.manage', 'inventory.manage') && allow(me, 'qrnfc.issue') && <button className="btn primary" disabled={!picked.length} onClick={printSel}><Printer size={15} /> إصدار وطباعة المحدد ({picked.length})</button>}
      </div>
      <Card flush>{r.loading ? <Spinner /> : !rows.length ? <Empty /> : <div className="tscroll"><table className="t">
        <thead><tr><th style={{ width: 36 }}><input type="checkbox" checked={all} onChange={(e) => setSel(e.target.checked ? Object.fromEntries(rows.map((x) => [x.kind + x.id, true])) : {})} /></th><th>{KIND_AR[f.kind]}</th><th>المشروع / الموقع</th><th>الوقود</th><th>رمز QR</th><th>الطباعة</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.id}>
          <td><input type="checkbox" checked={!!sel[x.kind + x.id]} onChange={(e) => setSel({ ...sel, [x.kind + x.id]: e.target.checked })} /></td>
          <td className="click" onClick={() => navigate(`/${x.kind === 'asset' ? 'assets' : 'tanks'}/${x.id}`)}><b>{x.code}</b><div className="small muted">{x.name}</div></td>
          <td className="small">{x.project_code || '—'}<div className="tiny muted">{x.site_name}</div></td><td className="small">{x.product_ar}</td>
          <td>{x.qr ? <Chip tone="good">نشط</Chip> : <Chip>لم يصدر</Chip>}{x.disabled_count > 0 && <div className="tiny muted">{x.disabled_count} رمز معطّل سابقًا</div>}</td>
          <td className="small">{x.qr ? (x.qr.prints ? `${x.qr.prints} مرة · ${dt(x.qr.last_printed_at)}` : 'لم يُطبع') : '—'}</td>
        </tr>)}</tbody></table></div>}</Card>
    </>
  );
}

/** صفحة المسح: /q/:token — تفتح السجل حسب صلاحية المستخدم */
export function QrScan({ token }) {
  const r = useApi('/qr/resolve/' + token, [token]);
  if (r.loading) return <Spinner />;
  if (r.error) return <div className="stack" style={{ maxWidth: 520, margin: '24px auto' }}><Title>مسح رمز QR</Title>
    <Alert tone="bad">{r.error.message}</Alert><button className="btn" onClick={() => navigate('/')}>الرئيسية</button></div>;
  const x = r.data;
  return (
    <div className="stack" style={{ maxWidth: 520, margin: '12px auto' }}>
      <Title sub="نتيجة مسح رمز QR">{x.kind_ar} {x.code}</Title>
      <div className="card" style={{ padding: 18 }} data-qr-kind={x.kind} data-qr-code={x.code}>
        <Chip tone="brand">{x.kind_ar}</Chip>
        <h2 style={{ margin: '8px 0 2px', fontSize: 24 }}>{x.code}</h2>
        <div className="muted">{x.name}</div>
        <div className="small mt">{x.project_code} · {x.site_name} · {x.product_ar}</div>
      </div>
      {x.can_fuel && <button className="btn primary lg block" onClick={() => navigate(x.fuel_link)}><Fuel size={18} /> تزويد هذه المعدة</button>}
      {x.can_use_as_source && <button className="btn primary lg block" onClick={() => navigate(x.fuel_link)}><Fuel size={18} /> الصرف من هذا الخزان</button>}
      <button className="btn block" onClick={() => navigate(x.link)}><ExternalLink size={16} /> فتح سجل ال{x.kind_ar}</button>
    </div>
  );
}

/* ================================================================== */
/* ٣) أرصدة المعدات                                                     */
/* ================================================================== */
/** بطاقة الرصيد في صفحة المعدة */
export function BalanceCard({ asset, onChange }) {
  const me = useMe();
  const [edit, setEdit] = useState(false); const [v, setV] = useState({ liters: '', reason: '' });
  const moves = useApi(`/balances/moves?asset_id=${asset.id}`, [asset.id, asset.balance_ml]);
  const save = async () => { try { await api(`/assets/${asset.id}/balance`, { method: 'PUT', body: v }); toast('حُدّث الرصيد وسُجلت الحركة'); setEdit(false); onChange?.(); moves.reload(); } catch (e) { fail(e); } };
  return (
    <Card title="رصيد المعدة" icon={<Wallet size={17} color="var(--brand)" />} actions={can(me, 'asset.manage') && allow(me, 'balances.add', 'balances.edit') && <button className="btn sm" onClick={() => { setV({ liters: asset.balance_ml == null ? '' : asset.balance_ml / 1000, reason: '' }); setEdit(true); }}><Pencil size={14} /> {asset.balance_ml == null ? 'إضافة رصيد' : 'تعديل الرصيد'}</button>}>
      <div className="row"><b className="num" style={{ fontSize: 26 }}>{asset.balance_ml == null ? '—' : liters(asset.balance_ml, 1)}</b><span className="muted">{asset.balance_ml == null ? 'لا يوجد رصيد مسجل (التزويد غير مقيد بالرصيد)' : 'لتر متاح للتزويد'}</span></div>
      {moves.data?.rows.slice(0, 4).map((m) => <div key={m.id} className="tiny muted" style={{ marginTop: 4 }}>{dt(m.created_at)} · {m.kind_ar} · {liters(m.before_ml, 1)} ← {liters(m.after_ml, 1)} لتر{m.reason ? ` · ${m.reason}` : ''}{m.fueling_number ? ` · ${m.fueling_number}` : ''} · {m.user_name}</div>)}
      {edit && <Modal title={`رصيد ${asset.code}`} onClose={() => setEdit(false)} footer={<><button className="btn primary" disabled={v.liters === '' || !v.reason} onClick={save}>حفظ</button><button className="btn" onClick={() => setEdit(false)}>إلغاء</button></>}>
        <Field label="الرصيد الجديد (لتر)" hint={`الحالي: ${asset.balance_ml == null ? 'غير مسجل' : liters(asset.balance_ml, 1) + ' لتر'}`}><input type="number" min="0" className="input" value={v.liters} onChange={(e) => setV({ ...v, liters: e.target.value })} /></Field>
        <Field label="السبب"><input className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="مثال: تخصيص أسبوعي" /></Field>
      </Modal>}
    </Card>
  );
}

function BalanceImport({ onClose, onDone }) {
  const [file, setFile] = useState(null); const [pv, setPv] = useState(null); const [busy, setBusy] = useState(false); const [reason, setReason] = useState(''); const [done, setDone] = useState(null);
  const check = async () => { setBusy(true); try { const fd = new FormData(); fd.append('file', file); setPv(await api('/balances/import/check', { method: 'POST', form: fd })); } catch (e) { fail(e); } finally { setBusy(false); } };
  const commit = async () => { setBusy(true); try { const r = await api('/balances/import/commit', { method: 'POST', body: { items: pv.items, reason } }); setDone(r); toast(`اعتُمد تعديل ${r.applied.length} رصيد`); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const ST = { change: ['info', 'تغيير'], unchanged: ['', 'بدون تغيير'], error: ['bad', 'خطأ'] };
  return (
    <Modal title="رفع ملف الأرصدة" wide onClose={onClose}>
      <div className="stack">
        <Alert tone="info">نزّل ملف الأرصدة من هذه الصفحة، واكتب القيم في عمود «الرصيد الجديد». الخانة الفارغة تُبقي الرصيد كما هو، و0 يُصفّره.</Alert>
        <label className="scan" style={{ display: 'block', cursor: 'pointer', padding: 18 }}><Upload size={26} color="var(--brand)" /><div style={{ fontWeight: 600, margin: '6px 0' }}>{file ? file.name : 'اختر ملف الأرصدة (.xlsx)'}</div>
          <input type="file" accept=".xlsx" hidden onChange={(e) => { setFile(e.target.files[0] || null); setPv(null); setDone(null); }} /></label>
        {!pv && <button className="btn primary" disabled={!file || busy} onClick={check}>{busy ? 'جارٍ الفحص…' : 'معاينة التغييرات'}</button>}
        {pv && <>
          <div className="row" style={{ flexWrap: 'wrap' }}><Chip>الصفوف {pv.summary.total}</Chip><Chip tone="info">تغيير {pv.summary.change}</Chip><Chip>بدون تغيير {pv.summary.unchanged}</Chip><Chip tone="bad">أخطاء {pv.summary.error}</Chip>
            <Chip tone="good">زيادة {liters(pv.summary.increase_ml, 1)} لتر</Chip><Chip tone="warn">تخفيض {liters(pv.summary.decrease_ml, 1)} لتر</Chip></div>
          <div className="tscroll" style={{ maxHeight: 320 }}><table className="t">
            <thead><tr><th>الصف</th><th>المعدة</th><th>الفرع / المشروع</th><th>قبل</th><th>بعد</th><th>الفرق</th><th>النتيجة</th></tr></thead>
            <tbody>{pv.rows.map((r) => <tr key={r.row} style={r.status === 'unchanged' ? { opacity: 0.6 } : null}>
              <td className="num">{r.row}</td><td><b>{r.code || '—'}</b><div className="tiny muted">{r.name}</div></td><td className="small">{r.branch_name}<div className="tiny muted">{r.project_code}</div></td>
              <td className="num">{r.before_ml === undefined ? '—' : liters(r.before_ml, 1)}</td><td className="num"><b>{r.after_ml === undefined ? '—' : liters(r.after_ml, 1)}</b></td>
              <td className="num" style={{ color: r.delta_ml > 0 ? 'var(--good)' : r.delta_ml < 0 ? 'var(--bad)' : undefined }}>{r.delta_ml ? (r.delta_ml > 0 ? '+' : '') + n(r.delta_ml / 1000, 1) : '—'}</td>
              <td><Chip tone={ST[r.status][0]}>{ST[r.status][1]}</Chip>{r.reason && <div className="tiny" style={{ color: 'var(--bad)' }}>{r.reason}</div>}</td></tr>)}</tbody></table></div>
          {pv.impact.length > 0 && <Card title="الأثر على الرصيد العام">{pv.impact.map((p) => <div key={p.branch_id} className="row small" style={{ marginBottom: 6 }}><b>{p.name}</b><span>المتاح {liters(p.available_ml, 1)}</span><span>{p.needed_ml >= 0 ? `يُسحب ${liters(p.needed_ml, 1)}` : `يعود ${liters(-p.needed_ml, 1)}`}</span>
            <span>بعد الاعتماد <b className="num">{liters(p.after_ml, 1)}</b> لتر</span><Chip tone={p.enough ? 'good' : 'bad'}>{p.enough ? 'يكفي' : 'لا يكفي'}</Chip></div>)}</Card>}
          {done ? <Alert tone="good">اعتُمد {done.applied.length} تعديل وسُجل كل تغيير في سجل الحركات. لم تُطبق {done.skipped} صفوف خاطئة.</Alert> : <>
            <Field label="سبب التعديل (يُسجل مع كل حركة)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: أرصدة الأسبوع" /></Field>
            <div className="row" style={{ flexWrap: 'wrap' }}><button className="btn" onClick={() => { setPv(null); setFile(null); }}>ملف آخر</button>
              {pv.summary.error > 0 && <button className="btn outline-good" onClick={() => downloadPost('/balances/import/errors.xlsx', { items: pv.items }, 'أخطاء-ملف-الأرصدة.xlsx').catch(fail)}><FileSpreadsheet size={15} /> ملف الأخطاء Excel</button>}
              <div className="grow" /><button className="btn primary" disabled={!pv.can_commit || !reason || busy} onClick={commit}>اعتماد {pv.summary.change} تغيير</button></div></>}
        </>}
      </div>
    </Modal>
  );
}

export function Balances() {
  const me = useMe();
  const org = useApi('/org').data;
  const [f, setF] = useState({ branch_id: '', project_id: '', q: '' });
  const r = useApi('/balances?' + qsOf(f), [qsOf(f)]);
  const [mf, setMf] = useState({ from: today(-30), to: today(), asset_id: '' });
  const mfAll = { ...mf, branch_id: f.branch_id, project_id: f.project_id };
  const mv = useApi('/balances/moves?' + qsOf(mfAll), [qsOf(mfAll), r.data]);
  const [modal, setModal] = useState(null);
  const manage = can(me, 'asset.manage') && allow(me, 'balances.import');
  const d = r.data;
  return (
    <>
      <Title sub="رصيد الوقود المخصص لكل معدة، مع سجل كل تغيير">أرصدة المعدات</Title>
      <div className="filters">
        <BranchProjectFilter f={f} setF={setF} org={org} me={me} />
        <input className="input" placeholder="بحث برقم المعدة أو اسمها" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <div className="grow" />
        {allow(me, 'balances.import', 'reports.excel') && <a className="btn outline-good" href={`/api/balances/export.xlsx?${qsOf({ branch_id: f.branch_id, project_id: f.project_id })}&token=${auth.token}`}><FileSpreadsheet size={16} /> تحميل ملف الأرصدة Excel</a>}
        {manage && <button className="btn primary" onClick={() => setModal('import')}><Upload size={15} /> رفع ملف الأرصدة</button>}
      </div>
      {!d ? <Spinner /> : <>
        <div className="mb"><StatBar icon={Wallet} items={[['المعدات', d.stats.assets], ['لها رصيد', d.stats.tracked], ['إجمالي الأرصدة (لتر)', liters(d.stats.total_ml)], ['رصيدها صفر', d.stats.zero],
          ...d.pools.map((p) => [`${p.name} (لتر)`, liters(p.pool_ml)])]} /></div>
        <Card flush>{!d.rows.length ? <Empty /> : <div className="tscroll"><table className="t">
          <thead><tr><th>رقم المعدة</th><th>اسم المعدة</th><th>الفرع</th><th>المشروع</th><th>الرصيد الحالي (لتر)</th><th>آخر حركة</th></tr></thead>
          <tbody>{d.rows.map((a) => <tr key={a.id} className="click" onClick={() => navigate('/assets/' + a.id)}>
            <td><b>{a.code}</b></td><td>{a.name}<div className="tiny muted">{CATEGORY[a.category]} · {PRODUCTS[a.fuel_type]}</div></td><td className="small">{a.branch_name || '—'}</td><td className="small">{a.project_code || '—'}</td>
            <td className="num"><b style={{ color: a.balance_ml === 0 ? 'var(--bad)' : undefined }}>{a.balance_ml == null ? '—' : liters(a.balance_ml, 1)}</b></td>
            <td className="small">{a.last_move_at ? <>{a.last_move_kind}<div className="tiny muted">{dt(a.last_move_at)}</div></> : '—'}</td></tr>)}</tbody></table></div>}</Card>
      </>}
      <Card className="mt" title="سجل حركات الأرصدة" icon={<History size={17} color="var(--brand)" />} flush
        actions={allow(me, 'reports.excel') && <a className="btn sm outline-good" href={`/api/balances/moves?${qsOf(mfAll)}&format=xlsx&token=${auth.token}`}><FileSpreadsheet size={14} /> تحميل سجل حركات الأرصدة Excel</a>}>
        <div className="filters" style={{ padding: '10px 12px', margin: 0 }}>
          <label className="field"><span>من</span><input type="date" className="input" value={mf.from} onChange={(e) => setMf({ ...mf, from: e.target.value })} /></label>
          <label className="field"><span>إلى</span><input type="date" className="input" value={mf.to} onChange={(e) => setMf({ ...mf, to: e.target.value })} /></label>
          <label className="field"><span>المعدة</span><select className="input" value={mf.asset_id} onChange={(e) => setMf({ ...mf, asset_id: e.target.value })}><option value="">كل المعدات</option>{d?.rows.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}</select></label>
        </div>
        {!mv.data ? <Spinner /> : !mv.data.rows.length ? <Empty>لا توجد حركات في الفترة</Empty> : <div className="tscroll"><table className="t">
          <thead><tr><th>التاريخ</th><th>المعدة</th><th>الحركة</th><th>قبل</th><th>بعد</th><th>الفرق</th><th>السبب</th><th>المستخدم</th></tr></thead>
          <tbody>{mv.data.rows.map((m) => <tr key={m.id}><td className="small">{dt(m.created_at)}</td><td><b>{m.asset_code}</b><div className="tiny muted">{m.branch_name} · {m.project_code}</div></td><td><Chip tone={m.kind === 'fueling' ? '' : 'info'}>{m.kind_ar}</Chip>{m.fueling_number && <div className="tiny muted">{m.fueling_number}</div>}</td>
            <td className="num">{liters(m.before_ml, 1)}</td><td className="num"><b>{liters(m.after_ml, 1)}</b></td><td className="num" style={{ color: m.delta_ml > 0 ? 'var(--good)' : 'var(--bad)' }}>{(m.delta_ml > 0 ? '+' : '') + n(m.delta_ml / 1000, 1)}</td>
            <td className="small">{m.reason || '—'}</td><td className="small">{m.user_name}</td></tr>)}</tbody></table></div>}
        {mv.data && mv.data.total > mv.data.rows.length && <div className="tiny muted" style={{ padding: 10 }}>يعرض آخر {mv.data.rows.length} من {mv.data.total} حركة — ملف Excel يتضمنها كلها.</div>}
      </Card>
      {modal === 'import' && <BalanceImport onClose={() => setModal(null)} onDone={() => r.reload()} />}
    </>
  );
}
void RefreshCw;
