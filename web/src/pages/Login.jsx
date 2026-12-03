import React, { useState } from 'react';
import { LogIn, Building2, Truck, UserRound, ShieldCheck } from 'lucide-react';
import { api, auth, useApi, fail, demoEnter } from '../lib.js';
import { PalettePicker } from '../ui.jsx';
import { TwoFactorLogin } from './Hub.jsx';

const TYPE = { client: ['الشركات العميلة', Building2], carrier: ['الناقلون والسائقون', Truck], platform: ['إدارة فيول آب', ShieldCheck] };

export default function Login({ onDone, open }) {
  const [email, setEmail] = useState(() => new URLSearchParams(location.search).get('email') || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const demo = useApi('/demo-accounts');
  async function login(e, em = email, pw = password) {
    e?.preventDefault(); setBusy(true);
    if (open && em && pw === 'FuelApp@2026' && !e) { try { await demoEnter(em); history.replaceState(null, '', '/'); onDone(); } catch (err) { fail(err); } finally { setBusy(false); } return; }
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email: em, password: pw } });
      if (r.need_2fa) { setChallenge(r.challenge); return; }
      auth.token = r.token; history.replaceState(null, '', '/'); onDone();
    } catch (err) { fail(err); } finally { setBusy(false); }
  }
  const groups = {};
  for (const a of demo.data || []) {
    if (a.company.includes('الجنوب')) continue;
    (groups[a.type] ||= {})[a.company] ||= [];
    if (!groups[a.type][a.company].some((x) => x.email === a.email)) groups[a.type][a.company].push(a);
  }
  return (
    <div className="login">
      <div className="hero">
        <div className="row"><div style={{ background: "#fff", borderRadius: 20, padding: "10px 16px" }}><img src="/brand/logo-full.png" alt="فيول آب" style={{ height: 96, display: "block" }} /></div></div>
        <div>
          <h1>الوقود من مستند أرامكو<br />إلى آخر لتر في المعدة.</h1>
          <p>منصة سعودية تجمع سوق نقل الوقود للشركات وإدارة الوقود داخل مواقعها: احجز الناقل، تابع الصهريج، استلم في الخزان، ووزّع على المعدات بشرائح NFC — مع تتبع كامل لكل عملية ولكل لتر.</p>
          <div className="pts">
            <div>مقارنة الناقلين المؤهلين بأسعار شفافة وتفصيل الرسوم</div>
            <div>الصور الأربع وتأكيد المستلم لكل تسليم</div>
            <div>دفتر مخزون للخزانات والتزويد المباشر دون ازدواج</div>
            <div>تقرير لكل معدة: من زوّدها ومتى وكم ومن أين</div>
          </div>
        </div>
        <div className="small" style={{ color: '#6f8699' }}>بيئة عرض — جميع البيانات تجريبية</div>
      </div>
      <div className="form">
        <div style={{ alignSelf: 'flex-start', marginBottom: 12, minWidth: 260 }}><PalettePicker down /></div>
        <h2 style={{ fontSize: 24, marginBottom: 6 }}>تسجيل الدخول</h2>
        <p className="muted" style={{ marginTop: 0 }}>اختر حساب تجربة أو ادخل ببريدك.</p>
        {challenge ? <TwoFactorLogin challenge={challenge} onDone={() => { history.replaceState(null, '', '/'); onDone(); }} onCancel={() => { setChallenge(null); setPassword(''); }} /> : <form onSubmit={login} className="stack">
          <input className="input" type="email" placeholder="البريد الإلكتروني" value={email} onChange={(e) => setEmail(e.target.value)} style={{ direction: 'ltr', textAlign: 'right' }} required />
          <input className="input" type="password" placeholder="كلمة المرور" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button className="btn primary lg" disabled={busy}><LogIn size={18} /> دخول</button>
        </form>}
        <DriverCode onDone={onDone} />
        <div className="small" style={{ marginTop: 10 }}>شركة جديدة؟ <a href="/register?type=client" style={{ color: 'var(--brand)', fontWeight: 600 }}>سجّل شركتك كعميل</a> · <a href="/register" style={{ color: 'var(--brand)', fontWeight: 600 }}>سجّل كشركة نقل</a></div>
        <div className="sep" style={{ margin: '22px 0 14px' }} />
        {open && <button className="btn primary lg block mb" disabled={busy} onClick={async () => { setBusy(true); try { await demoEnter(); history.replaceState(null, '', '/'); onDone(); } catch (err) { fail(err); } finally { setBusy(false); } }}>دخول بوابة الإدارة مباشرة (بلا كلمة مرور)</button>}
        <div className="small muted mb">{open ? 'أو اختر أي حساب تجريبي — دخول بضغطة دون كلمة مرور' : <>حسابات التجربة (كلمة المرور: <b className="num">FuelApp@2026</b>)</>}</div>
        <div className="stack" style={{ gap: 14, maxHeight: '52vh', overflowY: 'auto', paddingInlineEnd: 4 }}>
          {['client', 'carrier', 'platform'].filter((t) => groups[t]).map((t) => {
            const [label, I] = TYPE[t];
            return (
              <div key={t}>
                <div className="row small" style={{ fontWeight: 600, marginBottom: 6 }}><I size={15} /> {label}</div>
                {Object.entries(groups[t]).map(([co, list]) => (
                  <div key={co} style={{ marginBottom: 8 }}>
                    <div className="tiny muted" style={{ marginBottom: 4 }}>{co}</div>
                    <div className="grid g2" style={{ gap: 6 }}>
                      {list.map((a) => (
                        <button key={a.email + a.role} className="acct" onClick={() => login(null, a.email, 'FuelApp@2026')} disabled={busy}>
                          <UserRound size={16} color="var(--brand)" /><div><div style={{ fontWeight: 600, fontSize: 13 }}>{a.name}</div><div className="tiny muted">{a.role_ar}</div></div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** دخول السائق برقم الجوال وكود التفعيل الذي تعطيه له شركة النقل */
function DriverCode({ onDone }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await api('/auth/driver', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); auth.token = r.token; history.replaceState(null, '', '/'); onDone(); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  if (!open) return <button type="button" className="btn block mt" onClick={() => setOpen(true)}>سائق؟ ادخل بالجوال وكود التفعيل</button>;
  return (
    <form onSubmit={go} className="stack mt card" style={{ padding: 14 }}>
      <b className="small">دخول السائق</b>
      <input className="input" name="phone" inputMode="tel" placeholder="رقم الجوال 05XXXXXXXX" required style={{ direction: 'ltr', textAlign: 'right' }} />
      <input className="input" name="code" inputMode="numeric" maxLength={6} placeholder="كود التفعيل (6 أرقام)" required style={{ direction: 'ltr', textAlign: 'right', letterSpacing: 4 }} />
      <button className="btn primary" disabled={busy}>دخول</button>
      <div className="tiny muted">الكود يصلك من شركة النقل التي تعمل لديها.</div>
    </form>
  );
}
