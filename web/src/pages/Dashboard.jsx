import React, { useState } from 'react';
import {
  Fuel, Droplets, Container, Wallet, Clock, AlertTriangle, ArrowLeft, Building2, MapPin, Tractor, Nfc, Truck, Users, FilePlus2,
  ClipboardList, Link2, Calendar, Gauge, PackageCheck, ChevronLeft, Crown,
} from 'lucide-react';
import { useApi, navigate, liters, sar, n, dt, ago, EXC_TYPE, CATEGORY } from '../lib.js';
import { Card, Kpi, Bars, TankGauge, Meter, Spinner, Empty, Donut, SERIES } from '../ui.jsx';
import { Title, useMe, can } from '../ctx.jsx';

const RENEWAL = '2026-12-30T23:59:59+03:00';
const firstName = (name) => name.split(' ').find((w) => !w.endsWith('.') && !['م', 'د', 'أ'].includes(w)) || name;

/** بطاقة مؤشر موحّدة */
function Stat({ icon: I, label, value, unit, foot, onClick, primary, tone }) {
  return (
    <button type="button" className={'dk' + (primary ? ' primary' : '') + (tone ? ' ' + tone : '')} onClick={onClick}>
      <div className="dk-top"><span className="dk-ic"><I size={19} /></span><span className="dk-lbl">{label}</span></div>
      <div className="dk-val">{value}{unit && <small>{unit}</small>}</div>
      {foot && <div className="dk-foot">{foot}</div>}
    </button>
  );
}

/** «يحتاج انتباهك»: الملخص اليومي + التنبيهات في قائمة واحدة مرتبة حسب الأهمية */
function Attention({ items }) {
  const order = { bad: 0, warn: 1, info: 2 };
  const list = [...items].sort((a, b) => order[a.tone] - order[b.tone]);
  const urgent = list.filter((i) => i.tone !== 'info').length;
  return (
    <div className="card att">
      <div className="att-head"><b>يحتاج انتباهك</b><span className={'att-count ' + (list.some((i) => i.tone === 'bad') ? 'bad' : urgent ? 'warn' : 'good')}>{urgent ? `${urgent} بند` : 'لا شيء عاجل'}</span></div>
      {!list.length ? <div className="empty">كل شيء على ما يرام.</div> : <div className="att-list">{list.map((i, k) => (
        <a key={k} href={i.link} className={'att-row ' + i.tone} onClick={(e) => { e.preventDefault(); navigate(i.link); }}>
          <span className="att-dot" />
          <span className="grow"><span className="att-t">{i.title}</span>{i.detail && <span className="att-d">{i.detail}</span>}</span>
          <ChevronLeft size={16} className="muted" />
        </a>))}</div>}
    </div>
  );
}

function Plan() {
  const days = Math.max(0, Math.ceil((new Date(RENEWAL) - Date.now()) / 864e5));
  const pct = Math.min(100, Math.max(0, 100 - (days / 365) * 100));
  return (
    <div className="card plan-card">
      <div className="pc-top"><Crown size={18} /><b>الاشتراك</b><span className="pc-tag">تشغيل تجريبي</span></div>
      <div className="pc-name">باقة فيول آب للشركات</div>
      <div className="pc-sub">لوحة إدارة الوقود · سوق النقل · شرائح NFC</div>
      <div className="pc-bar"><i style={{ width: pct + '%' }} /></div>
      <div className="pc-row"><span>التجديد <b className="num">30/12/2026</b></span><span><b className="num">{days}</b> يومًا متبقيًا</span></div>
      <button className="btn sm" onClick={() => navigate('/contracts')}>إدارة الاشتراك</button>
    </div>
  );
}

/** المحفظة الرئيسية ومحافظ الفروع */
export function Wallets({ compact, data }) {
  const me = useMe();
  const ok = can(me, 'wallet.manage', 'finance.view', 'order.create');
  const r = useApi(ok && !data ? '/wallet' : null);
  const dd = data || r.data;
  if (!ok || !dd) return null;
  const { wallet: w, credit: c } = dd;
  const S = (h) => sar(h);
  const pct = (x) => (x.balance_halalas > 0 ? Math.round((x.reserved_halalas / x.balance_halalas) * 100) : 0);
  return (
    <div className="card wl">
      <div className="wl-head"><b>المحفظة الرئيسية ومحافظ الفروع</b>
        <span className="muted small">الإجمالي المتاح <b className="num" style={{ color: 'var(--ink)' }}>{S(w.totals.available_halalas)}</b> ر.س{c?.status === 'active' ? <> · الآجل المتاح <b className="num" style={{ color: 'var(--ink)' }}>{S(c.available_halalas)}</b> ر.س</> : null}</span>
        {compact && <a className="small" href="/wallet" onClick={(e) => { e.preventDefault(); navigate('/wallet'); }} style={{ color: 'var(--brand)', marginInlineStart: 'auto' }}>إدارة المحافظ</a>}</div>
      <div className="wl-grid">
        {w.main && <div className="wl-main" onClick={() => navigate('/wallet')}>
          <div className="wl-t"><Wallet size={18} /> المحفظة الرئيسية</div>
          <div className="wl-v"><span className="num">{S(w.main.available_halalas)}</span><small>ر.س متاح</small></div>
          <div className="wl-s">الرصيد {S(w.main.balance_halalas)} · محجوز {S(w.main.reserved_halalas)}</div>
          <div className="wl-bar"><i style={{ width: pct(w.main) + '%' }} /></div>
        </div>}
        <div className="wl-branches">{w.branches.map((b) => (
          <div key={b.branch_id} className="wl-br" onClick={() => navigate('/wallet')}>
            <div className="wl-t"><Building2 size={16} /> {b.name}</div>
            <div className="wl-v sm"><span className="num">{S(b.available_halalas)}</span><small>ر.س متاح</small></div>
            <div className="wl-s">الرصيد {S(b.balance_halalas)} · محجوز {S(b.reserved_halalas)}</div>
            <div className="wl-bar"><i style={{ width: pct(b) + '%' }} /></div>
          </div>))}
          {!w.branches.length && <div className="muted small" style={{ padding: 12 }}>لا توجد فروع — كل الرصيد في المحفظة الرئيسية.</div>}
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const me = useMe();
  const [f, setF] = useState({ from: '', to: '', project_id: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data: d, loading } = useApi('/dashboard?' + qs, [qs]);
  const org = useApi('/org');
  const brief = useApi('/briefing').data;
  if (loading && !d) return <Spinner />;
  if (!d) return null;
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const k = new Date(Date.now() - i * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
    days.push({ key: k, value: (d.daily.find((x) => x.d === k)?.ml || 0) / 1000, label: k, short: k.slice(8) });
  }
  const money = d.spend;
  const pending = d.open_exceptions.reduce((s, e) => s + e.n, 0) + d.awaiting_receipt_confirmation;
  const totalBalance = d.stock_ml + d.direct_balance_ml;
  const projects = d.by_project.filter((p) => p.ml > 0);
  const donut = projects.map((p, i) => ({ key: p.id, label: p.code, value: p.ml, color: SERIES[i % SERIES.length] }));
  const spendTotal = money ? (money.fuel_halalas == null ? null : money.transport_halalas + money.fuel_halalas) : null;
  const attention = [
    ...(d.needs_carrier || []).map((o) => ({ tone: 'bad', title: `الطلب ${o.number} يحتاج ناقلًا آخر`, detail: 'اعتذر الناقل أو انتهت مهلة الرد', link: '/orders/new?reoffer=' + o.id })),
    ...(brief?.items || []),
  ];
  const greeting = brief?.greeting || 'مرحبًا';
  const quick = [
    can(me, 'order.create') && ['/orders/new', FilePlus2, 'طلب نقل جديد'], can(me, 'fueling.create') && ['/fuel', Fuel, 'جلسة تزويد'],
    can(me, 'nfc.manage') && ['/nfc', Link2, 'ربط شريحة'], can(me, 'inventory.view') && ['/tanks', ClipboardList, 'جرد الخزانات'],
    can(me, 'report.view') && ['/reports', Gauge, 'التقارير'], can(me, 'asset.view') && ['/assets', Tractor, 'المعدات'],
    can(me, 'exception.decide') && ['/approvals', AlertTriangle, 'الموافقات'], can(me, 'team.manage') && ['/team', Users, 'المستخدمون'],
  ].filter(Boolean);
  return (
    <>
      <Title sub={`آخر تحديث ${dt(d.generated_at)}`}>لوحة التحكم</Title>
      <div className="stack" style={{ gap: 20 }}>
        {/* الترحيب والفترة */}
        <div className="dash-head">
          <div className="grow">
            <h2>{greeting}، {firstName(me.user.name)}</h2>
            <div className="muted small">{me.company.name} · {me.role_ar}</div>
          </div>
          <div className="dash-filters">
            <label className="pick"><Calendar size={15} /><span className="small muted">من</span><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
            <label className="pick"><Calendar size={15} /><span className="small muted">إلى</span><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
            {!me.scope_project_id && <label className="pick"><Building2 size={15} /><select value={f.project_id} onChange={(e) => setF({ ...f, project_id: e.target.value })}>
              <option value="">كل المشاريع</option>{(org.data?.projects || []).map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}</select></label>}
          </div>
        </div>

        {/* الوقود والمال */}
        <div className="dash-kpis">
          <Stat primary icon={Droplets} label="الرصيد الإجمالي للوقود" value={<span className="num">{liters(totalBalance)}</span>} unit="لتر" foot={`خزانات ${liters(d.stock_ml)} · تزويد مباشر ${liters(d.direct_balance_ml)}`} onClick={() => navigate('/tanks')} />
          <Stat icon={Fuel} label="المصروف آخر 30 يومًا" value={<span className="num">{liters(d.month_issued_ml)}</span>} unit="لتر" foot={`${n(d.issued_count)} عملية تزويد في الفترة`} onClick={() => navigate('/fuel/log')} />
          <Stat icon={PackageCheck} label="المستلم في الفترة" value={<span className="num">{liters(d.received_ml)}</span>} unit="لتر" foot="من رحلات النقل المؤكدة" onClick={() => navigate('/reports?tab=cycle')} />
          <Stat icon={Wallet} label="الإنفاق (نقل + وقود)" value={money ? (spendTotal == null ? 'غير متوفر كاملًا' : <span className="num">{sar(spendTotal)}</span>) : 'غير متاح لدورك'} unit={money && spendTotal != null ? 'ر.س' : null} foot="خلال الفترة المحددة" onClick={() => navigate('/reports?tab=cycle')} />
        </div>
        {/* التشغيل */}
        <div className="dash-kpis">
          <Stat icon={Truck} label="رحلات قيد التنفيذ" value={d.counts.active_trips} foot={d.trips_by_status.map((x) => `${x.label} ${x.n}`).slice(0, 2).join(' · ') || '—'} onClick={() => navigate('/trips')} />
          <Stat icon={Clock} label="التسليم في الموعد" value={d.on_time.pct == null ? '—' : <span className="num">{d.on_time.pct}٪</span>} foot={d.on_time.pct == null ? 'بيانات غير كافية' : `${d.on_time.on_time} من ${d.on_time.counted} رحلة`} onClick={() => navigate('/trips')} />
          <Stat icon={Tractor} label="المعدات والمركبات النشطة" value={d.counts.assets} foot={`${d.counts.active_tags} بشريحة NFC · ${d.counts.projects} مشاريع`} onClick={() => navigate('/assets')} />
          <Stat icon={AlertTriangle} label="عمليات معلّقة" value={pending} tone={pending ? 'warn' : ''} foot={pending ? 'استثناءات وتأكيدات بانتظار إجراء' : 'لا شيء معلّق'} onClick={() => navigate('/approvals')} />
        </div>

        {/* المحافظ */}
        <Wallets compact />

        {/* الانتباه + الإجراءات والاشتراك */}
        <div className="dash-main">
          <Attention items={attention} />
          <div className="stack" style={{ gap: 16 }}>
            <div className="card qa-card"><b>إجراءات سريعة</b>
              <div className="qa2">{quick.map(([to, I, l]) => <button key={to} onClick={() => navigate(to)}><I size={18} /><span>{l}</span></button>)}</div>
            </div>
            <Plan />
          </div>
        </div>

        {/* الرسوم */}
        <div className="grid g2">
          <Card title="الصرف اليومي للمعدات — آخر 14 يومًا" actions={<span className="small muted">لتر</span>}><Bars data={days} /></Card>
          <Card title="نسب الاستهلاك حسب المشروع">
            {donut.length ? (
              <div className="donut-wrap">
                <div className="legend">
                  {projects.map((p, i) => (
                    <div key={p.id} className="li"><span className="sw" style={{ background: SERIES[i % SERIES.length] }} /><span>{p.code} — {p.name}</span>
                      <b className="num">{liters(p.ml)} لتر · {Math.round((p.ml / d.issued_ml) * 100)}%</b></div>
                  ))}
                </div>
                <Donut data={donut} center={liters(d.issued_ml)} unit="لتر مصروف" />
              </div>
            ) : <Empty>لا يوجد صرف في الفترة</Empty>}
          </Card>
        </div>

        <div className="grid g-main">
          <Card title="ميزانية الوقود حسب المشروع" flush>
            <table className="t"><thead><tr><th>المشروع</th><th>المصروف</th><th style={{ width: '34%' }}>من الميزانية اللترية</th>{money && <th>التكلفة</th>}</tr></thead>
              <tbody>{d.by_project.map((p) => {
                const pct = p.budget_ml ? p.ml / p.budget_ml : null;
                return (<tr key={p.id} className="click" onClick={() => navigate('/projects')}><td><b>{p.code}</b><div className="small muted">{p.name}</div></td><td><span className="num">{liters(p.ml)}</span> لتر</td>
                  <td>{p.budget_ml ? <><Meter value={p.ml} max={p.budget_ml} tone={pct > 0.9 ? 'bad' : pct > 0.75 ? 'warn' : ''} /><div className="tiny muted" style={{ marginTop: 4 }}>{Math.round(pct * 100)}% من {liters(p.budget_ml)} لتر</div></> : <span className="muted small">بدون ميزانية</span>}</td>
                  {money && <td className="num">{sar(p.cost)}</td>}</tr>);
              })}</tbody></table>
          </Card>
          <Card title="آخر النشاط">
            {d.recent.length ? <ul className="feed">{d.recent.map((r) => (
              <li key={r.kind + r.id + r.at} onClick={() => navigate(r.kind === 'fueling' ? '/fuelings/' + r.id : '/trips/' + r.id)}>
                <div className={'fi ' + r.kind}>{r.kind === 'fueling' ? <Fuel size={18} /> : <Truck size={18} />}</div>
                <div className="grow"><div className="small" style={{ fontWeight: 600 }}>{r.kind === 'fueling' ? <>تزويد {r.subject} — <span className="num">{liters(r.quantity_ml)}</span> لتر</> : <>{r.ref}: {r.status_ar}</>}</div>
                  <div className="tiny muted">{r.actor || r.subject} · {ago(r.at)}</div></div>
              </li>))}</ul> : <Empty />}
          </Card>
        </div>

        <div className="grid g2">
          <Card title="الخزانات" actions={<a className="small" style={{ color: 'var(--brand)' }} href="/tanks" onClick={(e) => { e.preventDefault(); navigate('/tanks'); }}>التفاصيل</a>}>
            <div className="grid g2">{d.tanks.length ? d.tanks.map((t) => <div key={t.id} style={{ cursor: 'pointer' }} onClick={() => navigate('/tanks/' + t.id)}><TankGauge t={t} /></div>) : <Empty>لا توجد خزانات</Empty>}</div>
          </Card>
          <Card title="الأصول الأعلى استهلاكًا" flush>
            {d.top_assets.length ? <table className="t"><tbody>{d.top_assets.map((a) => (
              <tr key={a.id} className="click" onClick={() => navigate('/assets/' + a.id)}><td><b>{a.code}</b><div className="small muted">{a.name} · {CATEGORY[a.category]}</div></td>
                <td><span className="num">{liters(a.ml)}</span> لتر</td><td className="small muted">{a.n} عملية</td><td><ArrowLeft size={15} color="var(--muted)" /></td></tr>
            ))}</tbody></table> : <Empty />}
          </Card>
        </div>
      </div>
    </>
  );
}
