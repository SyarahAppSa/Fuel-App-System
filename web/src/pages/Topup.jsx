// «شحن المحفظة»: حسابات فيول آب البنكية للعميل، وطلب الشحن بمرجع التحويل والإيصال، ومتابعة الطلبات
import React, { useState } from 'react';
import { Landmark, Copy, Check, Upload, Send, FileText, Info, Plus, Pencil } from 'lucide-react';
import { api, useApi, navigate, auth, dt, dOnly, fail, toast, sar, today } from '../lib.js';
import { Card, Chip, Spinner, Empty, Alert, Field, Modal } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';

function CopyBtn({ text, label }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="tp-copy" onClick={(e) => { e.stopPropagation(); navigator.clipboard?.writeText(text).then(() => { setDone(true); toast(`نُسخ ${label}`); setTimeout(() => setDone(false), 1500); }).catch(() => fail('تعذر النسخ')); }} aria-label={`نسخ ${label}`}>
    {done ? <Check size={14} /> : <Copy size={14} />}</button>;
}

/** بطاقة حساب بنكي لفيول آب */
export function BankCard({ a, selected, onSelect }) {
  return (
    <div className={'tp-bank' + (selected ? ' on' : '') + (onSelect ? ' click' : '')} onClick={onSelect} data-bank={a.id}>
      <div className="tp-bank-top"><span className="tp-ic"><Landmark size={18} /></span><b>{a.bank_name}</b>{onSelect && <span className="tp-radio" />}</div>
      <div className="tp-lbl">اسم المستفيد</div><div className="tp-val">{a.beneficiary}</div>
      <div className="tp-lbl">رقم الآيبان (IBAN)</div><div className="tp-val ltr num">{a.iban_fmt}<CopyBtn text={a.iban} label="الآيبان" /></div>
      {a.account_no && <><div className="tp-lbl">رقم الحساب</div><div className="tp-val ltr num">{a.account_no}<CopyBtn text={a.account_no} label="رقم الحساب" /></div></>}
      {a.swift && <><div className="tp-lbl">SWIFT</div><div className="tp-val ltr num">{a.swift}</div></>}
      {a.demo && <div className="tp-demo">{a.note || 'حساب تجريبي'}</div>}
    </div>
  );
}

const ST = { pending: ['warn', 'بانتظار المطابقة'], approved: ['good', 'أُضيف للمحفظة'], rejected: ['bad', 'مرفوض'] };

export function TopupPage() {
  const me = useMe();
  const banks = useApi('/wallet/bank-accounts');
  const list = useApi('/wallet/topups');
  const [v, setV] = useState({ bank_account_id: '', amount_sar: '', transfer_date: today(), bank_ref: '' });
  const [file, setFile] = useState(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
  const manage = can(me, 'wallet.manage') && !me.scope_branch_id;
  const accs = banks.data || [];
  const sel = v.bank_account_id || (accs.length === 1 ? accs[0].id : '');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const fd = new FormData(); Object.entries({ ...v, bank_account_id: sel }).forEach(([k, x]) => fd.append(k, x)); if (file) fd.append('receipt', file);
      const r = await api('/wallet/topups', { method: 'POST', form: fd });
      setDone(r); setV({ bank_account_id: '', amount_sar: '', transfer_date: today(), bank_ref: '' }); setFile(null); list.reload();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };
  return (
    <>
      <Title sub="حوّل إلى أحد حسابات فيول آب البنكية ثم سجّل التحويل لإضافته إلى المحفظة الرئيسية">شحن المحفظة</Title>
      <div className="tp-steps"><span><b>١</b> اختر حساب فيول آب وحوّل المبلغ من بنكك</span><span><b>٢</b> سجّل المبلغ ومرجع التحويل وأرفق الإيصال</span><span><b>٣</b> تطابق مالية فيول آب التحويل ويُضاف الرصيد</span></div>
      <Card title="حسابات فيول آب البنكية" icon={<Landmark size={18} color="var(--brand)" />}>
        {banks.loading ? <Spinner /> : !accs.length ? <Empty>لا توجد حسابات متاحة حاليًا — تواصل مع الدعم الفني</Empty> : <>
          <div className="tp-banks">{accs.map((a) => <BankCard key={a.id} a={a} selected={sel === a.id} onSelect={manage ? () => setV({ ...v, bank_account_id: a.id }) : null} />)}</div>
          <div className="tiny muted mt"><Info size={12} /> اكتب رقم الطلب أو اسم شركتك في وصف التحويل لتسريع المطابقة. لا تحوّل لأي حساب غير المذكور هنا.</div></>}
      </Card>
      {!manage ? <div className="mt"><Alert tone="info">تسجيل الشحن لمدير الحساب أو المالية. تقدر تشارك أرقام الحسابات أعلاه مع المسؤول.</Alert></div> : (
        <Card className="mt" title="تسجيل التحويل" icon={<Send size={17} color="var(--brand)" />}>
          {done && <div className="mb"><Alert tone="good">أُرسل طلب الشحن <b className="num">{done.number}</b> — يُضاف المبلغ لمحفظتك بعد مطابقة التحويل، ويصلك إشعار.</Alert></div>}
          <form className="stack" onSubmit={submit}>
            <div className="grid g4">
              <Field label="الحساب الذي حوّلت له"><select className="input" value={sel} onChange={(e) => setV({ ...v, bank_account_id: e.target.value })} required data-bank-select>
                <option value="">اختر الحساب</option>{accs.map((a) => <option key={a.id} value={a.id}>{a.bank_name} — {a.iban.slice(-4)}</option>)}</select></Field>
              <Field label="المبلغ المحوّل (ر.س)"><input className="input num" type="number" min="1" step="0.01" value={v.amount_sar} onChange={(e) => setV({ ...v, amount_sar: e.target.value })} required /></Field>
              <Field label="تاريخ التحويل"><input className="input" type="date" max={today()} value={v.transfer_date} onChange={(e) => setV({ ...v, transfer_date: e.target.value })} required /></Field>
              <Field label="مرجع التحويل البنكي"><input className="input ltr" value={v.bank_ref} onChange={(e) => setV({ ...v, bank_ref: e.target.value })} placeholder="رقم العملية من بنكك" required /></Field>
            </div>
            <label className="tp-file"><Upload size={18} /><span>{file ? file.name : 'إرفاق إيصال التحويل (صورة أو PDF) — اختياري ويسرّع المطابقة'}</span><input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files[0] || null)} /></label>
            <div className="row"><div className="grow small muted">{v.amount_sar ? <>سيُضاف <b className="num">{Number(v.amount_sar).toLocaleString('en-US', { minimumFractionDigits: 2 })}</b> ر.س إلى المحفظة الرئيسية بعد المطابقة</> : null}</div>
              <button className="btn primary" disabled={busy}><Send size={15} /> إرسال طلب الشحن</button></div>
          </form>
        </Card>)}
      <Card className="mt" flush title="طلبات الشحن">{list.loading ? <Spinner /> : !list.data?.length ? <Empty>لا توجد طلبات شحن</Empty> : <div className="tscroll"><table className="t">
        <thead><tr><th>الطلب</th><th>المبلغ</th><th>الحساب</th><th>مرجع التحويل</th><th>التاريخ</th><th>الحالة</th></tr></thead>
        <tbody>{list.data.map((t) => <tr key={t.id} data-topup={t.number}>
          <td><b className="num">{t.number}</b><div className="tiny muted">{t.requested_by_name}</div></td>
          <td className="num"><b>{sar(t.amount_halalas)}</b> ر.س</td>
          <td className="small">{t.bank_name || '—'}{t.iban && <div className="tiny muted num ltr">…{t.iban.slice(-4)}</div>}</td>
          <td className="small num ltr">{t.bank_ref}{t.has_receipt && <div><a className="small" href={`/api/topups/${t.id}/receipt?token=${auth.token}`} target="_blank" rel="noreferrer"><FileText size={12} /> الإيصال</a></div>}</td>
          <td className="small">{t.transfer_date ? dOnly(t.transfer_date + 'T12:00:00Z') : dt(t.created_at)}</td>
          <td><Chip tone={ST[t.status][0]}>{ST[t.status][1]}</Chip>{t.decision_note && <div className="tiny muted">{t.decision_note}</div>}</td></tr>)}</tbody></table></div>}</Card>
      <div className="row mt"><button className="btn ghost" onClick={() => navigate('/wallet')}>← المحفظة والدفع الآجل</button></div>
    </>
  );
}

/** إدارة حسابات فيول آب البنكية (الأدمن) */
export function BankAccountsAdmin() {
  const me = useMe();
  const r = useApi('/admin/bank-accounts');
  const [edit, setEdit] = useState(null);
  const save = async (e) => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); b.active = b.active === 'on';
    try { await api('/admin/bank-accounts' + (edit.id ? '/' + edit.id : ''), { method: edit.id ? 'PUT' : 'POST', body: b }); toast('حُفظ الحساب'); setEdit(null); r.reload(); } catch (err) { fail(err); }
  };
  const fin = can(me, 'platform.finance');
  return (
    <Card title="حسابات فيول آب البنكية (تظهر للعملاء عند الشحن)" icon={<Landmark size={17} color="var(--brand)" />} actions={fin && <button className="btn sm primary" onClick={() => setEdit({ active: 1 })}><Plus size={14} /> إضافة حساب</button>}>
      {!r.data ? <Spinner /> : <div className="tp-banks">{r.data.map((a) => <div key={a.id} style={{ position: 'relative', opacity: a.active ? 1 : 0.5 }}>
        <BankCard a={a} />{fin && <button className="btn sm" style={{ position: 'absolute', top: 12, insetInlineEnd: 12 }} onClick={() => setEdit(a)}><Pencil size={13} /> تعديل</button>}
        {!a.active && <div className="tiny muted" style={{ marginTop: 4 }}>موقوف — لا يظهر للعملاء</div>}</div>)}</div>}
      {edit && <Modal title={edit.id ? 'تعديل حساب بنكي' : 'إضافة حساب بنكي'} onClose={() => setEdit(null)}><form className="stack" onSubmit={save}>
        <div className="grid g2"><Field label="اسم البنك"><input name="bank_name" className="input" defaultValue={edit.bank_name} required /></Field><Field label="اسم المستفيد"><input name="beneficiary" className="input" defaultValue={edit.beneficiary || 'شركة فيول آب لخدمات نقل الوقود'} required /></Field></div>
        <Field label="الآيبان" hint="SA + 22 رقمًا"><input name="iban" className="input ltr num" defaultValue={edit.iban_fmt} placeholder="SA00 0000 0000 0000 0000 0000" required /></Field>
        <div className="grid g3"><Field label="رقم الحساب"><input name="account_no" className="input ltr num" defaultValue={edit.account_no} /></Field><Field label="SWIFT"><input name="swift" className="input ltr" defaultValue={edit.swift} /></Field><Field label="الترتيب"><input name="sort" type="number" className="input" defaultValue={edit.sort || 0} /></Field></div>
        <Field label="ملاحظة داخلية"><input name="note" className="input" defaultValue={edit.note} /></Field>
        <label className="row small"><input type="checkbox" name="active" defaultChecked={edit.active !== 0} /> يظهر للعملاء</label>
        <button className="btn primary">حفظ</button></form></Modal>}
    </Card>
  );
}
