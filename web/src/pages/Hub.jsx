// صفحات: الأمان والتحقق بخطوتين، تفضيلات الإشعارات، رابط الاعتماد، لوحة الطوارئ، القنوات، تكلفة الذكاء، مساعد الدعم،
// قمع العملاء والتفعيل، الإيرادات، الكوبونات والدعوات، طوابير العمل
import React, { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, Smartphone, Mail, MessageCircle, Bell, Activity, AlertTriangle, CheckCircle2, Power, Cpu, Sparkles, Copy, RefreshCw, FileSpreadsheet, Gift, Percent, Users, Clock, Inbox, TrendingUp, Send, ExternalLink, XCircle, Undo2 } from 'lucide-react';
import { api, useApi, navigate, auth, dt, fail, toast, n, query, usePath } from '../lib.js';
import { Card, Chip, Spinner, Empty, Alert, Field, Modal } from '../ui.jsx';
import { Title, useMe } from '../ctx.jsx';

const ic = (I) => <I size={17} color="var(--brand)" />;
const sar = (h) => `${n((h || 0) / 100, 2)} ر.س`;
const qs = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();
const L = ({ to, children }) => (to?.startsWith('#') ? <a href={to}>{children}</a> : <a href={to} onClick={(e) => { e.preventDefault(); navigate(to); }}>{children}</a>);
const Tiles = ({ items }) => <div className="ops-tiles">{items.map((t) => <button key={t.key} type="button" className={'card ops-tile ' + (t.tone || '')} onClick={() => t.link && navigate(t.link)} data-tile={t.key}><span className="ico">{t.icon ? <t.icon size={18} /> : <Activity size={18} />}</span><span className="lbl">{t.label}</span><b className="num">{t.value}</b>{t.foot && <span className="tiny muted" style={{ gridColumn: '2' }}>{t.foot}</span>}</button>)}</div>;
const RangeBar = ({ f, setF, extra }) => (
  <div className="card filters row">{[['today', 'اليوم'], ['7d', '7 أيام'], ['30d', '30 يوم'], ['90d', '90 يوم'], ['all', 'الكل']].map(([k, l]) => <button key={k} type="button" className={'btn sm ' + ((f.range || '30d') === k && !f.from ? 'primary' : 'outline')} onClick={() => setF({ ...f, range: k, from: '', to: '' })}>{l}</button>)}
    <input className="input" type="date" value={f.from || ''} onChange={(e) => setF({ ...f, from: e.target.value })} /><input className="input" type="date" value={f.to || ''} onChange={(e) => setF({ ...f, to: e.target.value })} />{extra}</div>);

/* ================= الدخول بالرمز ================= */
export function TwoFactorLogin({ challenge, onDone, onCancel }) {
  const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); try { const r = await api('/auth/2fa', { method: 'POST', body: { challenge, code } }); auth.token = r.token; if (r.recovery_remaining != null) toast(`استُخدم رمز استرداد — المتبقي ${r.recovery_remaining}`); onDone(); } catch (err) { fail(err); } finally { setBusy(false); } };
  return (
    <form className="stack" onSubmit={go} data-2fa-form>
      <div className="row"><KeyRound size={20} color="var(--brand)" /><b>التحقق بخطوتين</b></div>
      <div className="small muted">أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة، أو أحد رموز الاسترداد (مثل ABCD-1234).</div>
      <input className="input num" autoFocus inputMode="text" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} data-2fa-code style={{ fontSize: 22, letterSpacing: 4, textAlign: 'center' }} />
      <button className="btn primary" disabled={busy || code.trim().length < 6}>تحقق ودخول</button>
      <button type="button" className="btn sm" onClick={onCancel}>رجوع</button>
    </form>
  );
}
/* ================= أمان حسابي ================= */
export function SecurityPage({ forced }) {
  const me = useMe(); const s = useApi('/security/2fa/status'); const [setup, setSetup] = useState(null); const [code, setCode] = useState(''); const [codes, setCodes] = useState(null);
  const start = async () => { try { setSetup(await api('/security/2fa/setup', { method: 'POST' })); } catch (e) { fail(e); } };
  const confirm = async () => { try { const r = await api('/security/2fa/confirm', { method: 'POST', body: { code } }); setCodes(r.recovery_codes); setSetup(null); setCode(''); s.reload(); toast('فُعّل التحقق بخطوتين'); } catch (e) { fail(e); } };
  const regen = async () => { const c = prompt('أدخل رمزًا من تطبيق المصادقة لإنشاء رموز استرداد جديدة'); if (!c) return; try { setCodes((await api('/security/2fa/recovery', { method: 'POST', body: { code: c } })).recovery_codes); s.reload(); } catch (e) { fail(e); } };
  const disable = async () => { const c = prompt('أدخل رمزًا من تطبيق المصادقة لتعطيل التحقق بخطوتين'); if (!c) return; try { await api('/security/2fa/disable', { method: 'POST', body: { code: c } }); s.reload(); toast('عُطّل التحقق بخطوتين'); } catch (e) { fail(e); } };
  if (!s.data) return <Spinner />;
  return (
    <div style={forced ? { maxWidth: 680, margin: '24px auto', padding: 16 } : null}>
      <Title sub="رمز من تطبيق المصادقة مع كل دخول — يحمي الحساب حتى لو انسرقت كلمة المرور">أمان حسابي</Title>
      {forced && <Alert tone="warn">سياسة هجوم تُلزم دورك ({me.role_ar}) بالتحقق بخطوتين. فعّله لمتابعة استخدام المنصة.</Alert>}
      {codes && <Card title="رموز الاسترداد — احفظها الآن" icon={ic(KeyRound)}><Alert tone="warn">تظهر مرة واحدة فقط. كل رمز يُستخدم مرة واحدة عند فقد الجوال.</Alert><div className="cx-codes" data-recovery>{codes.map((c) => <span key={c} className="num">{c}</span>)}</div><div className="row mt"><button className="btn" onClick={() => { navigator.clipboard?.writeText(codes.join('\n')); toast('نُسخت'); }}><Copy size={14} /> نسخ</button>{forced && <button className="btn primary" onClick={() => location.assign('/')}>متابعة إلى المنصة</button>}</div></Card>}
      <Card title="التحقق بخطوتين" icon={ic(ShieldCheck)}>
        {s.data.enabled ? <div className="stack"><div className="row"><Chip tone="good">مفعّل</Chip><span className="small muted">منذ {dt(s.data.enabled_at)} · رموز الاسترداد المتبقية: {s.data.recovery_remaining} من 10</span></div>
          <div className="row"><button className="btn outline" onClick={regen}><RefreshCw size={14} /> إنشاء رموز استرداد جديدة</button>{!s.data.required && <button className="btn" onClick={disable}>تعطيل</button>}</div></div>
          : !setup ? <div className="stack"><div className="small">ثبّت تطبيق مصادقة على جوالك (Google Authenticator أو Microsoft Authenticator أو Authy)، ثم اضغط «تفعيل».</div><button className="btn primary" data-2fa-start onClick={start}><ShieldCheck size={15} /> تفعيل التحقق بخطوتين</button></div>
            : <div className="cx-qr-body"><div className="cx-qr-label"><div dangerouslySetInnerHTML={{ __html: setup.qr_svg }} style={{ width: 190, height: 190 }} /><span className="tiny muted">امسح الرمز من التطبيق</span></div>
              <div className="stack"><div className="small">أو أدخل المفتاح يدويًا:</div><code className="num" style={{ direction: 'ltr', wordBreak: 'break-all' }} data-2fa-secret>{setup.secret}</code>
                <Field label="الرمز الظاهر في التطبيق"><input className="input num" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} data-2fa-confirm-code /></Field>
                <button className="btn primary" disabled={code.length < 6} onClick={confirm} data-2fa-confirm>تأكيد التفعيل</button></div></div>}
      </Card>
      {!forced && <Card title="الإشعارات" icon={ic(Bell)}><L to="/account/notifications">تفضيلات الإشعارات: الإيميل والواتساب لكل نوع ←</L></Card>}
    </div>
  );
}
/* ================= تفضيلات الإشعارات ================= */
export function NotifyPrefs() {
  const r = useApi('/me/notify-prefs'); const [p, setP] = useState(null);
  useEffect(() => { if (r.data) setP(r.data); }, [r.data]);
  if (!p) return <Spinner />;
  const setCat = (k, ch, v) => setP({ ...p, categories: { ...p.categories, [k]: { ...p.categories[k], [ch]: v ? 1 : 0 } } });
  const save = async () => { try { setP(await api('/me/notify-prefs', { method: 'PUT', body: p })); toast('حُفظت التفضيلات'); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub="اختر ما يصلك على الإيميل والواتساب — الإشعارات داخل المنصة تبقى كما هي">تفضيلات الإشعارات</Title>
      <Card title="القنوات" icon={ic(Bell)}>
        <div className="grid g2">
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={p.email} onChange={(e) => setP({ ...p, email: e.target.checked })} /> <Mail size={15} /> الإيميل ({p.address})</label>
          <div className="stack"><label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={p.whatsapp} onChange={(e) => setP({ ...p, whatsapp: e.target.checked })} data-wa-toggle /> <MessageCircle size={15} /> الواتساب</label>
            {p.whatsapp && <input className="input num" placeholder="05xxxxxxxx" value={p.whatsapp_phone} onChange={(e) => setP({ ...p, whatsapp_phone: e.target.value })} data-wa-phone />}</div>
        </div>
        <div className="tscroll mt"><table className="t"><thead><tr><th>النوع</th><th>الإيميل</th><th>الواتساب</th></tr></thead><tbody>{Object.entries(p.labels).map(([k, l]) => <tr key={k}><td>{l}</td><td><input type="checkbox" checked={!!p.categories[k]?.email} onChange={(e) => setCat(k, 'email', e.target.checked)} /></td><td><input type="checkbox" checked={!!p.categories[k]?.whatsapp} onChange={(e) => setCat(k, 'whatsapp', e.target.checked)} /></td></tr>)}</tbody></table></div>
        <label className="row small mt" style={{ gap: 6 }}><input type="checkbox" checked={p.quiet} onChange={(e) => setP({ ...p, quiet: e.target.checked })} /> لا ترسل بالليل (11 م – 8 ص) — عدا تنبيهات الرحلات الجارية والأمان</label>
        <div className="small muted mt">الموافقات تصلك مع زر «راجع واعتمد» يفتح الطلب ويعتمده بضغطة بعد مراجعته.</div>
        <button className="btn primary mt" onClick={save} data-save-prefs>حفظ</button>
      </Card>
    </>
  );
}
/* ================= صفحة رابط الاعتماد (عامة) ================= */
export function ActionLinkPage({ token }) {
  const r = useApi('/public/action/' + token); const [done, setDone] = useState(null); const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false);
  const act = async (decision) => { if (decision !== 'approve' && !comment.trim()) return toast(decision === 'reject' ? 'اكتب سبب الرفض' : 'اكتب المطلوب استكماله', 'bad'); setBusy(true); try { setDone(await api('/public/action/' + token, { method: 'POST', body: { decision, comment } })); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <div className="public-wrap"><div className="card" style={{ maxWidth: 560, margin: '24px auto' }}>
      <div className="row mb"><img src="/brand/logo-mark.png" height="36" alt="" /><b>هجوم</b></div>
      {r.loading ? <Spinner /> : r.error ? <Alert tone="bad">{r.error.message}</Alert> : done ? <div className="stack" data-action-done><Alert tone="good">{done.result} ✔{done.next ? ` — التالي: ${done.next.what} (${done.next.who})` : ''}{done.message ? ` — ${done.message}` : ''}</Alert><a className="btn" href={r.data.item.open_link}>فتح في المنصة</a></div> : <div className="stack">
        <div className="small muted">مرحبًا {r.data.for_user} — {r.data.item.type} بانتظار قرارك{r.data.item.step ? ` (${r.data.item.step})` : ''}</div>
        <h2 style={{ margin: 0 }} className="num">{r.data.item.no}</h2><div><b>{r.data.item.title}</b></div>
        {r.data.item.reason && <div className="small">{r.data.item.reason}</div>}
        <dl className="tk-dl"><dt>صاحب الطلب</dt><dd>{r.data.item.requester || '—'}</dd>{r.data.item.amount_sar > 0 && <><dt>القيمة</dt><dd>{n(r.data.item.amount_sar, 2)} ر.س</dd></>}{r.data.item.lines?.length > 0 && <><dt>الأصناف</dt><dd>{r.data.item.lines.map((l) => `${l.qty} × ${l.description}`).join('، ')}</dd></>}</dl>
        {!r.data.usable ? <Alert tone="warn">{r.data.reason}</Alert> : <>
          <textarea className="input" rows={2} placeholder="تعليق (إلزامي عند الرفض أو الإرجاع)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="row"><button className="btn outline-good" disabled={busy} data-act="approve" onClick={() => act('approve')}><CheckCircle2 size={15} /> اعتماد</button>{r.data.item.can_return && <button className="btn" disabled={busy} onClick={() => act('return')}><Undo2 size={15} /> إرجاع للاستكمال</button>}<button className="btn" disabled={busy} onClick={() => act('reject')}><XCircle size={15} /> رفض</button></div>
          <div className="tiny muted">يُسجَّل القرار باسمك ووقته. الرابط لمرة واحدة وينتهي بعد 72 ساعة.</div></>}
        <a className="small" href={r.data.item.open_link}>فتح الطلب كاملًا في المنصة <ExternalLink size={12} /></a>
      </div>}
    </div></div>
  );
}

/* ================= لوحة الطوارئ ================= */
export function OpsBoardAdmin() {
  const r = useApi('/admin/ops-board');
  useEffect(() => { const t = setInterval(() => r.reload(), 10000); return () => clearInterval(t); }, []);
  if (!r.data) return <Spinner />; const d = r.data;
  const setFlag = async (key, value) => { try { await api(`/admin/ops-board/flags/${key}`, { method: 'PUT', body: { value } }); toast('طُبّق فورًا'); r.reload(); } catch (e) { fail(e); } };
  const H = d.health;
  return (
    <>
      <Title sub={`مراقبة لحظية — تحديث تلقائي كل 10 ثوانٍ · آخر تحديث ${dt(d.at, { second: '2-digit' })}`}>لوحة الطوارئ</Title>
      {d.alerts.map((a, i) => <Alert key={i} tone={a.tone}>{a.tone === 'bad' ? '🚨' : '⚠️'} {a.text}</Alert>)}
      {!d.alerts.length && <Alert tone="good">لا تنبيهات حرجة الآن</Alert>}
      <Card title="يحتاج تدخلك" icon={ic(AlertTriangle)}>
        <div className="ops-tiles">{d.interventions.map((x) => <button key={x.key} type="button" className={'card ops-tile ' + x.tone} onClick={() => (x.link.startsWith('#') ? document.querySelector(x.link)?.scrollIntoView() : navigate(x.link))} data-iv={x.key}><span className="ico">{x.count ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}</span><span className="lbl">{x.label}</span><b className="num">{x.count}</b></button>)}</div>
      </Card>
      <div className="grid g2">
        <Card title="الحالة الآن" icon={ic(Activity)}><dl className="tk-dl"><dt>زمن استعلام القاعدة</dt><dd className="num">{H.db_ms} ms</dd><dt>تأخر المعالج p99</dt><dd className="num" style={H.loop_p99_ms > 150 ? { color: 'var(--bad)' } : null}>{H.loop_p99_ms} ms <span className="tiny muted">(فوق 150 = نحتاج موارد أكثر)</span></dd><dt>الذاكرة</dt><dd className="num">{H.rss_mb} MB (heap {H.heap_mb})</dd><dt>يعمل منذ</dt><dd className="num">{H.uptime_min} دقيقة</dd><dt>جلسات دخول (24 س)</dt><dd className="num">{H.sessions_24h}</dd><dt>Node</dt><dd className="num">{H.node}</dd></dl>
          <div className="tiny muted mt">رابط الفحص للمراقب الخارجي: <code className="num">/api/health</code></div></Card>
        <Card title="مفاتيح الطوارئ" icon={ic(Power)}>{d.flags.map((f) => <div key={f.key} className="cx-line" data-flag={f.key}>
          {f.type === 'bool' ? <label className="row" style={{ gap: 8 }}><input type="checkbox" disabled={!d.can_edit} checked={!!f.value} onChange={(e) => { if (confirm(`${e.target.checked ? 'تشغيل' : 'إيقاف'}: ${f.label}؟`)) setFlag(f.key, e.target.checked); }} /> <b>{f.label}</b></label>
            : <div className="row grow"><b>{f.label}</b><input className="input grow" disabled={!d.can_edit} defaultValue={f.value || ''} onBlur={(e) => (e.target.value || null) !== (f.value || null) && setFlag(f.key, e.target.value)} placeholder="فارغ = بدون" /></div>}
          {f.hint && <div className="tiny muted">{f.hint}</div>}{f.meta?.updated_at && <div className="tiny muted">آخر تغيير {dt(f.meta.updated_at)} — {f.meta.by_name}</div>}</div>)}</Card>
      </div>
      <Card title="المهام الدورية" icon={ic(Clock)}><div id="jobs" className="tscroll"><table className="t"><thead><tr><th>المهمة</th><th>الحالة</th><th>كل</th><th>آخر تشغيل</th><th>آخر نجاح</th><th>المدة</th><th>التشغيلات / الأخطاء</th><th>آخر خطأ</th></tr></thead><tbody>{d.jobs.map((j) => <tr key={j.name}><td>{j.label}</td><td><Chip tone={j.state === 'ok' ? 'good' : 'bad'}>{{ ok: 'سليمة', late: 'متأخرة', failing: 'تفشل' }[j.state]}</Chip></td><td className="num small">{j.interval_s >= 3600 ? `${j.interval_s / 3600} س` : `${j.interval_s} ث`}</td><td className="num small">{dt(j.last_start, { second: '2-digit' })}</td><td className="num small">{dt(j.last_ok)}</td><td className="num small">{j.last_ms ?? '—'} ms</td><td className="num small">{j.runs} / {j.failures}</td><td className="tiny">{j.last_error || '—'}</td></tr>)}</tbody></table></div></Card>
      <Card title="آخر أخطاء الخادم" icon={ic(AlertTriangle)}><div id="errors">{!d.errors.length ? <Empty>لا أخطاء مسجلة</Empty> : <div className="tscroll"><table className="t"><thead><tr><th>الوقت</th><th>المسار</th><th>الخطأ</th></tr></thead><tbody>{d.errors.map((e) => <tr key={e.id}><td className="num small">{dt(e.at)}</td><td className="num tiny">{e.method} {e.path}</td><td className="tiny">{e.message}</td></tr>)}</tbody></table></div>}</div></Card>
    </>
  );
}

/* ================= القنوات: واتساب والإيميل ================= */
export function MessagingAdmin() {
  const tab = query().tab || 'whatsapp'; const setTab = (t) => navigate('/admin/messaging?tab=' + t, true); usePath();
  return (
    <>
      <Title sub="رسائل الموافقات والرحلات والمالية تصل الواتساب والإيميل حسب تفضيلات كل مستخدم — المفاتيح تُحفظ مشفّرة">واتساب والإيميل</Title>
      <div className="tabs">{[['whatsapp', 'ربط واتساب'], ['email', 'ربط الإيميل'], ['log', 'سجل الرسائل']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'log' ? <MessageLog /> : <Integration k={tab} key={tab} />}
    </>
  );
}
function Integration({ k }) {
  const r = useApi('/admin/integrations/' + k, [k]); const [v, setV] = useState({}); const [test, setTest] = useState(null);
  if (!r.data) return <Spinner />; const d = r.data;
  const save = async (enabled) => { try { await api('/admin/integrations/' + k, { method: 'PUT', body: { ...v, ...(enabled != null ? { enabled } : {}) } }); toast('حُفظ'); setV({}); r.reload(); } catch (e) { fail(e); } };
  const run = async () => { setTest({ busy: true }); try { setTest(await api(`/admin/integrations/${k}/test`, { method: 'POST' })); r.reload(); } catch (e) { setTest(null); fail(e); } };
  return (
    <div className="grid g2">
      <Card title="الحالة" icon={ic(k === 'whatsapp' ? MessageCircle : Mail)}>
        <div className="row"><Chip tone={d.mode === 'live' ? 'good' : 'warn'}>{d.mode === 'live' ? 'إرسال فعلي' : 'محاكاة — تُسجل الرسائل ولا تُرسل'}</Chip></div>
        <ol className="small mt" style={{ paddingInlineStart: 18, lineHeight: 1.9 }}>{d.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        {d.webhook_url && <div className="small">رابط الـWebhook: <code className="num" style={{ direction: 'ltr' }}>{d.webhook_url}</code></div>}
        {d.last_test && <Alert tone={d.last_test.ok ? 'good' : 'bad'}>آخر اختبار {dt(d.last_test.at)}: {d.last_test.msg}</Alert>}
      </Card>
      <Card title="المفاتيح" icon={ic(KeyRound)}>
        <div className="stack">{d.fields.map((f) => <Field key={f.key} label={f.label}><input className="input num" style={{ direction: 'ltr' }} type={f.secret ? 'password' : 'text'} placeholder={f.secret && f.set ? f.value : ''} defaultValue={f.secret ? '' : f.value} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} data-int-field={f.key} /></Field>)}</div>
        <div className="row mt"><button className="btn primary" onClick={() => save()} data-int-save>حفظ</button><button className="btn outline" onClick={run} disabled={test?.busy}>{test?.busy ? 'جارٍ الاختبار…' : 'اختبار الاتصال'}</button>
          {d.enabled ? <button className="btn" onClick={() => save(false)}>إيقاف الإرسال الفعلي</button> : <button className="btn outline-good" onClick={() => save(true)}>تفعيل الإرسال الفعلي</button>}</div>
        {test && !test.busy && <Alert tone={test.ok ? 'good' : 'bad'}>{test.msg}</Alert>}
      </Card>
    </div>
  );
}
function MessageLog() {
  const [f, setF] = useState({ status: query().status || '', channel: '', q: '' }); const r = useApi('/admin/messages?' + qs(f), [qs(f)]);
  const d = r.data;
  return (
    <>
      {d && <Tiles items={[{ key: 'wa', label: 'واتساب (30 يوم)', value: d.stats.whatsapp.total, foot: `${d.modes.whatsapp === 'live' ? 'فعلي' : 'محاكاة'} · فشل ${d.stats.whatsapp.by.failed || 0} · $${n(d.stats.whatsapp.cost_usd, 2)}`, icon: MessageCircle }, { key: 'em', label: 'إيميل (30 يوم)', value: d.stats.email.total, foot: `${d.modes.email === 'live' ? 'فعلي' : 'محاكاة'} · فشل ${d.stats.email.by.failed || 0}`, icon: Mail }, { key: 'p', label: 'الإرسال', value: d.paused ? 'موقوف' : 'يعمل', tone: d.paused ? 'bad' : 'good', link: '/admin/ops-board', icon: Power }]} />}
      <div className="card filters row"><input className="input grow" placeholder="بحث بالعنوان أو المستلم" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /><select className="input" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}><option value="">كل القنوات</option><option value="whatsapp">واتساب</option><option value="email">إيميل</option></select><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">كل الحالات</option>{['queued', 'sent', 'delivered', 'read', 'failed', 'simulated'].map((s) => <option key={s} value={s}>{{ queued: 'بالطابور', sent: 'أُرسلت', delivered: 'وصلت', read: 'قُرئت', failed: 'فشلت', simulated: 'محاكاة' }[s]}</option>)}</select></div>
      {!d ? <Spinner /> : !d.rows.length ? <Empty>لا رسائل</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>الوقت</th><th>القناة</th><th>المستلم</th><th>الرسالة</th><th>النوع</th><th>الحالة</th><th /></tr></thead><tbody>{d.rows.map((m) => <tr key={m.id} data-msg={m.status}>
        <td className="num small">{dt(m.created_at)}{m.not_before && m.status === 'queued' && <div className="tiny muted">بعد ساعات الهدوء {dt(m.not_before)}</div>}</td><td>{m.channel === 'whatsapp' ? <MessageCircle size={15} /> : <Mail size={15} />}</td><td className="small">{m.user_name}<div className="tiny muted num" style={{ direction: 'ltr' }}>{m.to_addr}</div></td>
        <td className="small"><b>{m.subject}</b><div className="tiny muted">{m.body?.slice(0, 120)}</div>{m.action_link_id && <Chip tone="info">برابط اعتماد</Chip>}</td><td className="tiny">{m.category_ar}</td><td><Chip tone={{ failed: 'bad', simulated: 'warn', queued: 'info' }[m.status] || 'good'}>{m.status_ar}</Chip>{m.error && <div className="tiny" style={{ color: 'var(--bad)' }}>{m.error}</div>}</td>
        <td>{m.status === 'failed' && <button className="btn sm" onClick={async () => { await api(`/admin/messages/${m.id}/retry`, { method: 'POST' }); r.reload(); }}>إعادة</button>}</td></tr>)}</tbody></table></div></div>}
    </>
  );
}

/* ================= تكلفة الذكاء الاصطناعي ================= */
export function AiCosts() {
  const r = useApi('/admin/ai'); if (!r.data) return <Spinner />; const d = r.data;
  const setCap = async () => { const v = prompt('السقف اليومي بالدولار', d.config.daily_cap_usd); if (v == null) return; try { await api('/admin/ai/cap', { method: 'PUT', body: { usd: v } }); r.reload(); } catch (e) { fail(e); } };
  const max = Math.max(1e-9, ...d.daily.map((x) => x.usd));
  return (
    <>
      <Title sub="الاستهلاك الفعلي لكل استدعاء، وسقف صرف يومي يتحول بعده لمحرك قاعدي مجاني">تكلفة الذكاء الاصطناعي</Title>
      <Alert tone={d.available.ok ? 'good' : 'warn'}>{d.available.ok ? `Claude مفعّل — الصرف اليوم $${n(d.spent_today, 3)} من سقف $${d.config.daily_cap_usd}` : d.available.reason}</Alert>
      {!d.config.key && <Alert tone="info">للتفعيل: أضف في إعدادات الخادم (Render) المتغيرات ANTHROPIC_API_KEY وAI_MODEL وأسعار الرموز AI_PRICE_IN_PER_MTOK / AI_PRICE_OUT_PER_MTOK. حتى ذلك الحين تعمل الميزات بالمحرك القاعدي.</Alert>}
      <Tiles items={[{ key: 'c', label: 'التكلفة (30 يوم)', value: `$${n(d.total_usd, 2)}`, foot: `${n(d.total_usd * 3.75, 2)} ر.س`, icon: Cpu }, { key: 'k', label: 'الاستدعاءات', value: n(d.calls), foot: `Claude ${d.claude_calls} · قاعدي ${d.fallback_calls} · فشل ${d.failures}`, icon: Sparkles }, { key: 'a', label: 'متوسط الاستدعاء', value: `$${n(d.avg_cost, 4)}`, icon: Activity }, { key: 'p', label: 'من دخل هجوم', value: d.cost_pct_of_revenue == null ? '—' : `${n(d.cost_pct_of_revenue, 2)}%`, icon: Percent }, { key: 'm', label: 'المتوقع لهذا الشهر', value: `$${n(d.month_projection_usd, 2)}`, icon: TrendingUp }]} />
      <div className="row mb"><button className="btn outline" onClick={setCap}>تعديل السقف اليومي (${d.config.daily_cap_usd})</button><L to="/admin/ops-board">إيقاف الذكاء من لوحة الطوارئ</L></div>
      <div className="grid g2">
        <Card title="حسب الميزة" icon={ic(Sparkles)}>{!d.by_feature.length ? <Empty>لا استدعاءات بعد</Empty> : <table className="t"><thead><tr><th>الميزة</th><th>استدعاءات</th><th>Claude / قاعدي</th><th>التكلفة</th></tr></thead><tbody>{d.by_feature.map((x) => <tr key={x.feature}><td>{{ support_assist: 'مساعد الدعم (ملخص ورد مقترح)' }[x.feature] || x.feature}</td><td className="num">{x.calls}</td><td className="num">{x.claude} / {x.rules}</td><td className="num">${n(x.cost_usd, 3)}</td></tr>)}</tbody></table>}</Card>
        <Card title="الصرف اليومي" icon={ic(TrendingUp)}>{!d.daily.length ? <Empty>—</Empty> : <div className="cx-bars">{d.daily.map((x) => <div key={x.day} title={`${x.day}: $${x.usd.toFixed(3)}`}><span style={{ height: `${Math.max(3, x.usd / max * 100)}%` }} /></div>)}</div>}</Card>
      </div>
    </>
  );
}
/** لوحة مساعد الدعم داخل التذكرة */
export function SupportAiPanel({ id, onUse, onPriority, current }) {
  const [d, setD] = useState(null); const [busy, setBusy] = useState(false);
  const load = async (refresh) => { setBusy(true); try { setD(await api(`/admin/tickets/${id}/ai${refresh ? '?refresh=1' : ''}`)); } catch (e) { fail(e); } finally { setBusy(false); } };
  useEffect(() => { setD(null); load(false); }, [id]);
  return (
    <div className="ai-panel" data-ai-panel>
      <div className="row"><Sparkles size={15} color="var(--brand)" /><b>مساعد الدعم</b>{d && <span className="tiny muted">{d.engine === 'claude' ? 'بالذكاء الاصطناعي' : 'بالمحرك القاعدي'}</span>}<div className="grow" /><button type="button" className="btn sm" onClick={() => load(true)} disabled={busy}><RefreshCw size={13} /></button></div>
      {!d ? <div className="tiny muted">جارٍ التحليل…</div> : <>
        <div className="small"><b>الملخص:</b> {d.summary}</div>
        <div className="small">الأولوية المقترحة: <Chip tone={{ urgent: 'bad', high: 'warn' }[d.priority] || ''}>{{ urgent: 'عاجلة', high: 'عالية', normal: 'عادية', low: 'منخفضة' }[d.priority]}</Chip> <span className="tiny muted">{d.reasons}</span>{d.priority !== current && <button type="button" className="btn sm" onClick={() => onPriority(d.priority)}>اعتمادها</button>}</div>
        <div className="ai-reply">{d.suggested_reply}</div>
        <button type="button" className="btn sm outline" onClick={() => onUse(d.suggested_reply)} data-ai-use>استخدم الرد المقترح (راجعه قبل الإرسال)</button></>}
    </div>
  );
}

/* ================= قمع العملاء والتفعيل ================= */
export function FunnelAdmin() {
  const [tab, setTab] = useState(query().tab || 'funnel'); const [f, setF] = useState({ range: '30d', type: '', source: '' });
  const r = useApi(tab === 'funnel' ? '/admin/funnel?' + qs(f) : '/admin/activation', [tab, qs(f)]);
  return (
    <>
      <Title sub="من التسجيل إلى أول طلب ثم الطلب المتكرر — حسب مصدر العميل، مع التذكيرات الآلية لمن لم يبدأ">قمع العملاء والتفعيل</Title>
      <div className="tabs">{[['funnel', 'القمع حسب المصدر'], ['activation', 'سجّلوا وما بدأوا']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'funnel' ? <>
        <RangeBar f={f} setF={setF} extra={<><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">عملاء وناقلون</option><option value="client">الشركات العميلة</option><option value="carrier">الناقلون</option></select>{r.data?.all_sources && <select className="input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}><option value="">كل المصادر</option>{r.data.all_sources.map((s) => <option key={s}>{s}</option>)}</select>}</>} />
        {!r.data?.steps ? <Spinner /> : <>
          <div className="funnel">{r.data.steps.map((s, i) => <div key={s.key} className="fn-step" data-step={s.key}><div className="fn-bar" style={{ width: `${Math.max(8, s.of_all)}%` }}><b className="num">{s.count}</b></div><div><b>{s.label}</b> <span className="tiny muted">{i ? `${s.of_prev}% من السابقة · ` : ''}{s.of_all}% من المسجلين</span></div></div>)}</div>
          <div className="grid g2 mt">
            <Card title="حسب المصدر" icon={ic(TrendingUp)}><table className="t"><thead><tr><th>المصدر</th><th>سجّلوا</th><th>أول طلب</th><th>التحويل</th></tr></thead><tbody>{r.data.sources.map((s) => <tr key={s.source} className="click" onClick={() => setF({ ...f, source: s.source })}><td>{s.source}</td><td className="num">{s.registered}</td><td className="num">{s.first_order}</td><td className="num">{s.registered ? Math.round(s.first_order / s.registered * 100) : 0}%</td></tr>)}</tbody></table></Card>
            <Card title="الشركات" icon={ic(Users)}><div className="tscroll" style={{ maxHeight: 380 }}><table className="t"><thead><tr><th>الشركة</th><th>المصدر</th><th>المرحلة</th></tr></thead><tbody>{r.data.companies.map((c) => <tr key={c.id} className="click" onClick={() => navigate(`/admin/companies/${c.id}`)}><td>{c.name}<div className="tiny muted">{c.type === 'client' ? 'عميل' : 'ناقل'} · {dt(c.created_at)}</div></td><td className="small">{c.source}</td><td className="small">{c.repeat ? 'متكرر' : c.delivered ? 'أول تسليم' : c.first_order ? 'أول طلب' : c.approved ? 'معتمد' : 'سجّل'}</td></tr>)}</tbody></table></div></Card>
          </div></>}
      </> : !r.data?.stages ? <Spinner /> : <>
        <Tiles items={Object.entries(r.data.stages).map(([k, l]) => ({ key: k, label: l, value: r.data.counts[k] || 0, tone: 'warn' }))} />
        <Alert tone="info">التذكير الآلي داخل المنصة (ويصل واتساب/إيميل حسب تفضيلات المستخدم): {r.data.steps.map((s) => `بعد ${s[1] < 48 ? s[1] + ' ساعة' : Math.round(s[1] / 24) + ' أيام'} «${s[2]}»`).join('، ')} — مرة واحدة لكل مرحلة.</Alert>
        {!r.data.rows.length ? <Empty>كل الشركات بدأت</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>الشركة</th><th>المرحلة</th><th>منذ</th><th>المسؤول</th><th>المصدر</th><th>التذكيرات</th></tr></thead><tbody>{r.data.rows.map((c) => <tr key={c.id} className="click" data-act-row={c.stage} onClick={() => navigate(`/admin/companies/${c.id}`)}><td><b>{c.name}</b><div className="tiny muted">{c.type === 'client' ? 'عميل' : 'ناقل'}</div></td><td><Chip tone="warn">{c.stage_ar}</Chip></td><td className="num small">{c.hours < 48 ? `${c.hours} ساعة` : `${Math.round(c.hours / 24)} يوم`}</td><td className="small">{c.admin_name}<div className="tiny muted">{c.admin_email}</div></td><td className="small">{c.source}</td><td className="tiny">{c.reminders.map((x) => x.step).join('، ') || '—'}</td></tr>)}</tbody></table></div></div>}
      </>}
    </>
  );
}

/* ================= الإيرادات ================= */
export function RevenueAdmin() {
  const [f, setF] = useState({ range: '30d' }); const r = useApi('/admin/revenue?' + qs(f), [qs(f)]);
  const d = r.data; const max = d ? Math.max(1, ...d.daily.map((x) => x.fee)) : 1;
  return (
    <>
      <Title sub="رسوم خدمة هجوم من الفواتير الصادرة، وحجم النقل، والمحصّل والمتأخر — بتوقيت الرياض">الإيرادات</Title>
      <RangeBar f={f} setF={setF} extra={<a className="btn outline-good" href={`/api/admin/revenue?${qs({ ...f, format: 'xlsx' })}&token=${auth.token}`}><FileSpreadsheet size={15} /> Excel</a>} />
      {!d ? <Spinner /> : <>
        <Tiles items={[{ key: 'fee', label: 'إيراد هجوم (رسوم المنصة)', value: sar(d.kpis.fee_halalas), foot: d.kpis.change_pct == null ? 'لا فترة سابقة للمقارنة' : `${d.kpis.change_pct > 0 ? '▲' : '▼'} ${Math.abs(d.kpis.change_pct)}% عن الفترة السابقة`, tone: 'good', icon: TrendingUp }, { key: 'gmv', label: 'حجم النقل', value: sar(d.kpis.gmv_halalas), foot: `نسبة الرسوم ${d.kpis.take_rate_pct}%` }, { key: 'inv', label: 'الفواتير', value: d.kpis.invoices, foot: `${d.kpis.active_clients} عميل نشط` }, { key: 'disc', label: 'خصومات الكوبونات والدعوات', value: sar(d.kpis.discounts_halalas), icon: Gift }, { key: 'out', label: 'غير محصّل', value: sar(d.kpis.outstanding_halalas), tone: d.kpis.outstanding_halalas ? 'warn' : '' }, { key: 'top', label: 'شحن المحافظ المعتمد', value: sar(d.kpis.topups_halalas), foot: `${d.kpis.topups} عملية` }]} />
        <Card title="الإيراد اليومي" icon={ic(TrendingUp)}>{!d.daily.length ? <Empty>لا فواتير في الفترة</Empty> : <div className="cx-bars tall">{d.daily.map((x) => <div key={x.day} title={`${x.day}: ${sar(x.fee)} · ${x.n} فاتورة`}><span style={{ height: `${Math.max(3, x.fee / max * 100)}%` }} /><i className="tiny">{x.day.slice(5)}</i></div>)}</div>}</Card>
        <div className="grid g2">
          <Card title="أعلى العملاء" icon={ic(Users)}><table className="t"><thead><tr><th>العميل</th><th>الفواتير</th><th>الرسوم</th></tr></thead><tbody>{d.by_client.map((x) => <tr key={x.key}><td>{x.label}</td><td className="num">{x.n}</td><td className="num">{sar(x.fee)}</td></tr>)}</tbody></table></Card>
          <Card title="حسب طريقة الدفع والناقل" icon={ic(Activity)}><table className="t"><tbody>{d.by_method.map((x) => <tr key={x.key}><td>{x.label}</td><td className="num">{x.n}</td><td className="num">{sar(x.fee)}</td></tr>)}</tbody></table><table className="t mt"><thead><tr><th>الناقل</th><th>رحلات</th><th>النقل</th></tr></thead><tbody>{d.by_carrier.slice(0, 6).map((x) => <tr key={x.key}><td>{x.label}</td><td className="num">{x.n}</td><td className="num">{sar(x.gmv)}</td></tr>)}</tbody></table></Card>
        </div>
      </>}
    </>
  );
}

/* ================= الكوبونات والدعوات ================= */
export function GrowthAdmin() {
  const p = useApi('/admin/promos'); const rf = useApi('/admin/referrals'); const me = useMe(); const [b, setB] = useState({ kind: 'percent' }); const [s, setS] = useState(null);
  useEffect(() => { if (rf.data) setS(rf.data.settings); }, [rf.data]);
  const create = async () => { try { await api('/admin/promos', { method: 'POST', body: b }); toast('أُنشئ الكوبون'); setB({ kind: 'percent' }); p.reload(); } catch (e) { fail(e); } };
  const toggle = async (x) => { try { await api(`/admin/promos/${x.id}`, { method: 'PUT', body: { ...x, value: x.kind === 'fixed' ? x.value / 100 : x.value, active: !x.active } }); p.reload(); } catch (e) { fail(e); } };
  const saveRef = async () => { try { await api('/admin/referrals/settings', { method: 'PUT', body: s }); toast('حُفظت الإعدادات'); rf.reload(); } catch (e) { fail(e); } };
  const admin = me.caps.includes('platform.admin');
  return (
    <>
      <Title sub="الخصم يطبق على رسوم خدمة هجوم فقط — لا يمس أجرة الناقل">الكوبونات و«ادعُ شركة»</Title>
      <div className="grid g2">
        <Card title="كوبون جديد" icon={ic(Percent)}>{admin ? <div className="stack">
          <div className="grid g2"><Field label="الكود"><input className="input num" value={b.code || ''} onChange={(e) => setB({ ...b, code: e.target.value.toUpperCase() })} data-promo-code /></Field><Field label="النوع"><select className="input" value={b.kind} onChange={(e) => setB({ ...b, kind: e.target.value })}><option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت (ر.س)</option></select></Field>
            <Field label="القيمة"><input className="input num" type="number" value={b.value || ''} onChange={(e) => setB({ ...b, value: e.target.value })} data-promo-value /></Field><Field label="حد الاستخدام (فارغ = بلا حد)"><input className="input num" type="number" value={b.max_uses || ''} onChange={(e) => setB({ ...b, max_uses: e.target.value })} /></Field>
            <Field label="ينتهي في"><input className="input" type="date" value={b.expires_on || ''} onChange={(e) => setB({ ...b, expires_on: e.target.value })} /></Field><Field label="ملاحظة (حملة / مسوّق)"><input className="input" value={b.note || ''} onChange={(e) => setB({ ...b, note: e.target.value })} /></Field></div>
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={!!b.first_order_only} onChange={(e) => setB({ ...b, first_order_only: e.target.checked })} /> للطلب الأول فقط</label>
          <button className="btn primary" onClick={create} data-promo-save>إنشاء الكوبون</button></div> : <Empty>للمدير فقط</Empty>}</Card>
        <Card title="برنامج «ادعُ شركة واكسب»" icon={ic(Gift)}>{s && <div className="stack">
          <label className="row small" style={{ gap: 6 }}><input type="checkbox" disabled={!admin} checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> البرنامج مفعّل (يظهر لمدراء الشركات)</label>
          <div className="grid g2"><Field label="خصم الشركة المدعوة على رسوم أول طلب %"><input className="input num" type="number" disabled={!admin} value={s.invitee_pct} onChange={(e) => setS({ ...s, invitee_pct: e.target.value })} /></Field><Field label="مكافأة الداعي عن كل شركة % (على فاتورته الجاية)"><input className="input num" type="number" disabled={!admin} value={s.reward_pct} onChange={(e) => setS({ ...s, reward_pct: e.target.value })} /></Field>
            <Field label="أقصى خصم للداعي في فاتورة واحدة %" hint="الزائد ينتقل للفاتورة التي بعدها"><input className="input num" type="number" disabled={!admin} value={s.max_pct} onChange={(e) => setS({ ...s, max_pct: e.target.value })} /></Field><Field label="مكافأة نقدية إضافية للمحفظة (ر.س، اختياري)"><input className="input num" type="number" disabled={!admin} value={s.reward_sar} onChange={(e) => setS({ ...s, reward_sar: e.target.value })} /></Field>
            <Field label="فترة الانتظار قبل صرف المكافأة (يوم)" hint="تُلغى المكافأة إن أُلغيت فاتورة المدعوة خلالها"><input className="input num" type="number" disabled={!admin} value={s.hold_days} onChange={(e) => setS({ ...s, hold_days: e.target.value })} /></Field></div>
          {admin && <button className="btn primary" onClick={saveRef}>حفظ</button>}
          {rf.data && <div className="small muted">سجّلوا بدعوة {rf.data.stats.registered} · أكملوا أول تسليم {rf.data.stats.qualified} · زيارات الروابط {rf.data.stats.visits} · خصومات المدعوين {n(rf.data.stats.invitee_discount_sar)} ر.س · خصومات الداعين {n(rf.data.stats.referrer_discount_sar)} ر.س</div>}</div>}</Card>
      </div>
      <Card title={`الكوبونات (${p.data?.length || 0})`} icon={ic(Percent)}>{!p.data?.length ? <Empty>لا كوبونات</Empty> : <table className="t"><thead><tr><th>الكود</th><th>الخصم</th><th>الاستخدام</th><th>الخصم الممنوح</th><th>ينتهي</th><th>ملاحظة</th><th /></tr></thead><tbody>{p.data.map((x) => <tr key={x.id}><td className="num"><b>{x.code}</b></td><td>{x.kind === 'percent' ? `${x.value}%` : `${x.value / 100} ر.س`}{x.first_order_only ? ' · أول طلب' : ''}</td><td className="num">{x.used}{x.max_uses ? ` / ${x.max_uses}` : ''}</td><td className="num">{sar(x.discount)}</td><td className="num small">{x.expires_on || '—'}</td><td className="small">{x.note || '—'}</td><td>{admin && <button className="btn sm" onClick={() => toggle(x)}>{x.active ? 'إيقاف' : 'تفعيل'}</button>}</td></tr>)}</tbody></table>}</Card>
      {rf.data?.rows.length > 0 && <Card title="الدعوات" icon={ic(Users)}><table className="t"><thead><tr><th>الداعي</th><th>المدعوة</th><th>الحالة</th><th>المكافأة</th><th>التاريخ</th></tr></thead><tbody>{rf.data.rows.map((x) => <tr key={x.id}><td>{x.referrer_name}</td><td>{x.invitee_name}</td><td>{x.status}</td><td className="num">{x.reward_halalas ? sar(x.reward_halalas) : '—'}</td><td className="num small">{dt(x.created_at)}</td></tr>)}</tbody></table></Card>}
    </>
  );
}
/** صفحة الشركة: ادعُ شركة واكسب (بنفس نموذج «إهدِ واكسب») */
export function ReferralsPage() {
  const r = useApi('/referrals'); if (r.error) return <Alert tone="bad">{r.error.message}</Alert>; if (!r.data) return <Spinner />;
  const d = r.data, s = d.settings; const link = `${location.origin}${d.path}`; const short = link.replace(/^https?:\/\//, '');
  const msg = `سجّل شركتك في هجوم لنقل الوقود وإدارته، وخذ خصم ${s.invitee_pct}% على رسوم أول طلب: ${link}`;
  const share = async () => { try { if (navigator.share) await navigator.share({ title: 'هجوم', text: msg, url: link }); else { await navigator.clipboard?.writeText(msg); toast('نُسخت رسالة الدعوة'); } } catch { /* أُلغيت المشاركة */ } };
  if (!s.enabled) return <><Title>ادعُ شركة واكسب</Title><Alert tone="info">البرنامج غير متاح حاليًا.</Alert></>;
  return (
    <div className="ref-page">
      <div className="ref-hero" data-ref-hero>
        <div className="ref-gift">🎁</div>
        <div className="ref-kicker">ادعُ شركة واكسب</div>
        <h2>أعطِ خصم {s.invitee_pct}%<br />واكسب {s.reward_pct}% عن كل شركة</h2>
        <p>كل شركة تسجّل من رابطك وتكمل أول تسليم تعطيك خصم {s.reward_pct}% على رسوم فاتورتك الجاية — ويتجمّع لين {s.max_pct}%.</p>
      </div>
      <div className="card ref-link">
        <div className="ref-url"><span className="num" dir="ltr" data-ref-link>{short}</span><button type="button" className="btn sm outline" onClick={() => { navigator.clipboard?.writeText(link); toast('نُسخ الرابط'); }}>نسخ</button></div>
        <div className="ref-btns"><a className="btn ref-wa" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(msg)}`}><MessageCircle size={16} /> واتساب</a><button type="button" className="btn ref-share" onClick={share} data-ref-share><Send size={16} /> مشاركة…</button></div>
      </div>
      <div className="ref-stats">
        <div className="card"><b className="num" data-stat="visits">{d.stats.visits}</b><span>زيارات الرابط</span></div>
        <div className="card"><b className="num" data-stat="registered">{d.stats.registered}</b><span>سجّلوا</span></div>
        <div className="card"><b className="num" data-stat="subscribed">{d.stats.subscribed}</b><span>أكملوا أول تسليم</span></div>
        <div className="card ref-next"><b className="num" data-stat="next">{d.stats.next_discount_pct}%</b><span>خصمك الجاي</span></div>
      </div>
      <div className="card ref-progress">
        <div className="row"><b>طريقك لخصم {d.progress.target_pct}%</b><div className="grow" /><span className="small muted">{d.progress.done} من {d.progress.steps} شركات</span></div>
        <div className="ref-steps">{Array.from({ length: d.progress.steps }, (_, i) => <span key={i} className={i < d.progress.done ? 'on' : ''} />)}</div>
        <div className="small muted">أول شركة تكمل أول تسليم = خصم {s.reward_pct}% على فاتورتك الجاية.{d.stats.banked_pct > d.stats.next_discount_pct && ` (رصيدك ${d.stats.banked_pct}% — الزائد ينتقل للفاتورة التي بعدها)`}</div>
      </div>
      <div className="card ref-how">
        <h3>كيف يشتغل</h3>
        <div className="ref-how-row"><span>📤</span><div>شارك رابطك مع الشركات اللي تحتاج نقل الوقود أو إدارته</div></div>
        <div className="ref-how-row"><span>🏷️</span><div>تاخذ الشركة خصم {s.invitee_pct}% على رسوم خدمة هجوم في أول طلب</div></div>
        <div className="ref-how-row"><span>🎁</span><div>تاخذ خصم {s.reward_pct}% على رسوم فاتورتك الجاية عن كل شركة تكمل أول تسليم — يُضاف تلقائيًا بعد {s.hold_days} يومًا</div></div>
      </div>
      {d.rows.length > 0 && <Card title="الشركات المدعوة" icon={ic(Users)}><table className="t"><thead><tr><th>الشركة</th><th>الحالة</th><th>التاريخ</th></tr></thead><tbody>{d.rows.map((x) => <tr key={x.id}><td>{x.invitee_name}</td><td className="small">{x.status_ar}</td><td className="num small">{dt(x.created_at)}</td></tr>)}</tbody></table></Card>}
      {d.used.length > 0 && <Card title="خصوماتك المستخدمة" icon={ic(Gift)}><table className="t"><tbody>{d.used.map((u) => <tr key={u.id}><td className="num">{u.number}</td><td className="num">{u.pct}%</td><td className="num">{sar(u.discount_halalas)}</td><td className="num small">{dt(u.at)}</td></tr>)}</tbody></table></Card>}
      <div className="tiny muted" style={{ textAlign: 'center' }}>الخصم على رسوم خدمة هجوم فقط ولا يمس أجرة الناقل. رمز دعوتك: <b className="num">{d.code}</b></div>
    </div>
  );
}
/** الرابط المختصر /i/<الرمز>: يسجّل الزيارة ثم يحوّل للتسجيل */
export function RefLanding({ code }) {
  const [info, setInfo] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => {
    let v = null; try { v = localStorage.getItem('fa_vid') || Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('fa_vid', v); localStorage.setItem('fa_ref', code); } catch { /* */ }
    api(`/public/ref/${encodeURIComponent(code)}/visit`, { method: 'POST', body: { visitor: v } }).then(setInfo).catch(setErr);
  }, [code]);
  return (
    <div className="public-wrap"><div className="ref-page" style={{ maxWidth: 520, margin: '24px auto' }}>
      <div className="ref-hero"><div className="ref-gift">🎁</div><div className="ref-kicker">دعوة من {info?.company || 'شركة في هجوم'}</div><h2>خصم {info?.invitee_pct ?? 10}% على رسوم أول طلب</h2><p>هجوم: احجز ناقل الوقود، تابع الصهريج، استلم بالصور وتأكيد المستلم، وأدر الوقود داخل مواقعك.</p></div>
      {err ? <Alert tone="bad">{err.message}</Alert> : <a className="btn primary lg block" href={`/register?type=client&ref=${encodeURIComponent(code)}`} data-ref-register>سجّل شركتك الآن</a>}
      <a className="small" style={{ textAlign: 'center', display: 'block', marginTop: 10 }} href={`/register?ref=${encodeURIComponent(code)}`}>أو سجّل كشركة نقل</a>
    </div></div>
  );
}
/* ================= طوابير العمل ================= */
export function QueuesAdmin() {
  const [f, setF] = useState({ kind: query().kind || '', mine: '', overdue: '', days: 7 }); const r = useApi('/admin/queues?' + qs(f), [qs(f)]);
  useEffect(() => { const t = setInterval(() => r.reload(), 30000); return () => clearInterval(t); }, [qs(f)]);
  if (!r.data) return <Spinner />; const d = r.data;
  const claim = async (x, release) => { try { await api(`/admin/queues/${x.kind}/${x.id}/${release ? 'release' : 'claim'}`, { method: 'POST' }); r.reload(); } catch (e) { fail(e); } };
  const sla = async (k) => { const v = prompt('المهلة بالساعات', d.sla[k]); if (!v) return; try { await api('/admin/queues/sla', { method: 'PUT', body: { [k]: v } }); r.reload(); } catch (e) { fail(e); } };
  return (
    <>
      <Title sub="كل عمل يدوي ينتظر فريق هجوم — بمهلة، وباسم من استلمه، ومؤشرات أداء لكل موظف">طوابير العمل</Title>
      <div className="ops-tiles">{d.summary.map((s) => <button key={s.kind} type="button" className={'card ops-tile ' + (s.overdue ? 'bad' : s.open ? 'warn' : 'good')} onClick={() => setF({ ...f, kind: f.kind === s.kind ? '' : s.kind })} data-q={s.kind}><span className="ico"><Inbox size={18} /></span><span className="lbl">{s.label}</span><b className="num">{s.open}{s.overdue > 0 && <small style={{ color: 'var(--bad)' }}> · {s.overdue} متأخرة</small>}</b><span className="tiny muted" style={{ gridColumn: 2 }}>المهلة {s.sla_h} س{d.can_edit && <a href="#" onClick={(e) => { e.preventDefault(); e.stopPropagation(); sla(s.kind); }}> (تعديل)</a>} · الوسيط {s.median_h ?? '—'} س</span></button>)}</div>
      <div className="card filters row"><label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={!!f.mine} onChange={(e) => setF({ ...f, mine: e.target.checked ? '1' : '' })} /> المستلمة باسمي</label><label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={!!f.overdue} onChange={(e) => setF({ ...f, overdue: e.target.checked ? '1' : '' })} /> المتأخرة فقط</label>{f.kind && <Chip>{d.summary.find((s) => s.kind === f.kind)?.label} <a href="#" onClick={(e) => { e.preventDefault(); setF({ ...f, kind: '' }); }}>×</a></Chip>}</div>
      {!d.items.length ? <Empty>لا بنود — كل شيء منجز</Empty> : <div className="card dtable"><div className="tscroll"><table className="t"><thead><tr><th>النوع</th><th>البند</th><th>العمر</th><th>المهلة</th><th>مع</th><th /></tr></thead><tbody>{d.items.map((x) => <tr key={x.kind + x.id} data-item={x.kind}>
        <td className="small">{x.kind_ar}</td><td><b>{x.title}</b><div className="tiny muted">{x.sub}</div></td><td className="num small">{x.age_h} س</td><td>{x.overdue ? <Chip tone="bad">متأخرة {Math.abs(x.due_in_h)} س</Chip> : <Chip tone="info">باقي {x.due_in_h} س</Chip>}</td>
        <td className="small">{x.claimed_by || '—'}</td><td className="row" style={{ gap: 4 }}>{x.claimed_mine ? <button className="btn sm" onClick={() => claim(x, true)}>ترك</button> : !x.claimed_by && <button className="btn sm outline" onClick={() => claim(x)} data-claim>استلام</button>}<button className="btn sm primary" onClick={() => navigate(x.link)}>فتح</button></td></tr>)}</tbody></table></div></div>}
      <Card title={`أداء الفريق (آخر ${d.days} أيام)`} icon={ic(Users)}>{!d.staff.length ? <Empty>لا بنود منجزة في الفترة</Empty> : <table className="t"><thead><tr><th>الموظف</th><th>أنجز</th><th>بعد المهلة</th><th>المتوسط</th><th>الوسيط</th></tr></thead><tbody>{d.staff.map((s) => <tr key={s.user_id}><td>{s.name}</td><td className="num">{s.done}</td><td className="num">{s.late}</td><td className="num">{s.avg_h} س</td><td className="num">{s.median_h} س</td></tr>)}</tbody></table>}</Card>
    </>
  );
}
/* ================= أمان الإدارة ================= */
export function SecurityAdmin() {
  const r = useApi('/admin/security'); const me = useMe(); if (!r.data) return <Spinner />; const d = r.data;
  const set = async (k, v) => { if (!confirm(v ? 'تفعيل الإلزام؟ من لم يفعّل سيُطلب منه التفعيل عند دخوله القادم.' : 'إلغاء الإلزام؟')) return; try { await api('/admin/security/policy', { method: 'PUT', body: { [k]: v } }); r.reload(); } catch (e) { fail(e); } };
  const reset = async (u) => { if (!confirm(`إعادة ضبط التحقق بخطوتين لـ ${u.name}؟ سيُطلب منه التفعيل من جديد.`)) return; const code = me?.security?.twofa ? prompt('أدخل رمز التحقق بخطوتين الخاص بك لتأكيد الإجراء') : ''; if (code === null) return; try { await api('/security/2fa/disable', { method: 'POST', body: { user_id: u.id, code } }); r.reload(); } catch (e) { fail(e); } };
  const admin = me.caps.includes('platform.staff');
  return (
    <>
      <Title sub="التحقق بخطوتين يمنع الدخول حتى لو انسرقت كلمة المرور">أمان الإدارة</Title>
      <Card title="السياسة" icon={ic(ShieldCheck)}>
        <label className="row" style={{ gap: 8 }}><input type="checkbox" disabled={!admin} checked={d.require_platform} onChange={(e) => set('require_platform', e.target.checked)} data-policy-platform /> <b>إلزام موظفي هجوم (الإدارة والعمليات والمراجعة والدعم) بالتحقق بخطوتين</b></label>
        <label className="row mt" style={{ gap: 8 }}><input type="checkbox" disabled={!admin} checked={d.require_company_admins} onChange={(e) => set('require_company_admins', e.target.checked)} /> إلزام مدراء حسابات الشركات أيضًا</label>
        <div className="small muted mt">تفعيلك الشخصي من <L to="/account/security">أمان حسابي</L>.</div>
      </Card>
      <Card title="موظفو هجوم" icon={ic(Users)}><table className="t"><thead><tr><th>الموظف</th><th>الدور</th><th>التحقق بخطوتين</th><th /></tr></thead><tbody>{d.staff.map((u) => <tr key={u.id}><td>{u.name}<div className="tiny muted">{u.email}</div></td><td className="small">{u.role}</td><td>{u.enabled ? <Chip tone="good">مفعّل منذ {dt(u.enabled_at)}</Chip> : <Chip tone="bad">غير مفعّل</Chip>}</td><td>{admin && u.enabled && <button className="btn sm" onClick={() => reset(u)}>إعادة ضبط (جوال مفقود)</button>}</td></tr>)}</tbody></table></Card>
    </>
  );
}
