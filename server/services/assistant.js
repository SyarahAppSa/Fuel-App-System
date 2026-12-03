// «مساعد فيول آب»: يفهم أسئلة العميل/الناقل (عربي فصيح ولهجة سعودية)، يقرأ البيانات المسموح بها فقط
// حسب صلاحيات المستخدم ونطاقه، ويستند لمقالات المساعدة المعتمدة. لا يعدّل أي بيانات؛ يحيل للإجراء المعتمد
// أو يفتح تذكرة. التذاكر تصل لصندوق الدعم في الأدمن، ورد الموظف يظهر في نفس المحادثة.
import { q, uid, now, audit, HttpError, L, notifyUser } from '../db.js';
import { TRIP_STATUS_AR } from './trips.js';
import { PRODUCTS } from './documents.js';
import { TAG_STATUS_AR } from './fueling.js';
import { MOVE_AR } from './balances.js';

/* ================================================================== */
/* فهم السؤال                                                          */
/* ================================================================== */
export const norm = (t) => String(t || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[؟?!.,،]/g, ' ').replace(/\s+/g, ' ').trim();
// [الكلمة بعد التطبيع، الوزن]
const INTENTS = {
  human: [['موظف', 3], ['اكلم', 3], ['كلم', 2], ['بشري', 3], ['احد يرد', 3], ['خدمه العملاء', 3], ['تواصل', 2], ['اتصل', 2], ['ابي احد', 3], ['مسوول', 2], ['شخص', 2], ['تحويل للدعم', 3]],
  ticket: [['تذكره', 3], ['تذكرتي', 3], ['البلاغ', 2], ['بلاغي', 3], ['وش صار علي', 2]],
  excel: [['اكسل', 3], ['excel', 3], ['ملف', 2], ['انرفع', 3], ['رفعت', 2], ['الرفع', 2], ['استيراد', 3], ['الصفوف', 2], ['انرفض الملف', 3]],
  qr: [['qr', 3], ['كيو ار', 3], ['كيوار', 3], ['باركود', 3], ['شريحه', 3], ['شرائح', 3], ['nfc', 3], ['ان اف سي', 3], ['الكرت', 2], ['ما يقرا', 2], ['مايقرا', 2], ['الملصق', 2], ['ما يمسح', 2]],
  balance: [['رصيد', 3], ['الرصيد', 3], ['ما تعدل', 2], ['ماتعدل', 2], ['ما تغير', 1], ['انخصم', 2], ['ينخصم', 2], ['الحصه', 2]],
  docs: [['تقرير', 3], ['تقارير', 3], ['فاتوره', 3], ['فواتير', 3], ['كشف', 2], ['ضريبيه', 2], ['مستحقات', 2]],
  trip: [['وين', 1], ['فين', 1], ['متي يوصل', 3], ['يوصل', 2], ['وصل', 1], ['الصهريج', 3], ['الوايت', 3], ['الشحنه', 3], ['الرحله', 3], ['رحلتي', 3], ['طلبي', 3], ['الطلب', 2], ['تاخر', 3], ['متاخر', 3],
    ['السواق', 3], ['السائق', 3], ['الناقل', 2], ['الديزل', 1], ['موعد', 2], ['التسليم', 2]],
  modify: [['عدل', 1], ['غير ', 1], ['الغ', 1], ['احذف', 2], ['زود', 1], ['صفر', 1]],
  greet: [['السلام', 2], ['هلا', 2], ['مرحبا', 2], ['صباح', 1], ['مساء', 1], ['اهلين', 2], ['اهلا', 2]],
  thanks: [['شكرا', 3], ['يعطيك العافيه', 3], ['مشكور', 3], ['تسلم', 3], ['الله يعافيك', 3]],
};
const ORDER = ['human', 'ticket', 'excel', 'qr', 'balance', 'docs', 'trip', 'greet', 'thanks'];
export function detect(text) {
  const t = ' ' + norm(text) + ' ';
  const score = Object.fromEntries(Object.entries(INTENTS).map(([k, ws]) => [k, ws.reduce((s, [w, n]) => s + (t.includes(w) ? n : 0), 0)]));
  // طلب تعديل صريح على رصيد/طلب/صلاحيات: المساعد لا ينفّذه
  if (score.modify && /(عدل|غير|زود|صفر|احذف|الغ)[^ ]* (لي )?(ال)?(رصيد|طلب|الطلب|صلاحي|رحله)/.test(t)) return 'modify';
  const best = ORDER.filter((k) => score[k] > 0).sort((a, b) => score[b] - score[a] || ORDER.indexOf(a) - ORDER.indexOf(b))[0];
  return best || 'unknown';
}

/* ================================================================== */
/* أدوات                                                               */
/* ================================================================== */
const ago = (iso) => { if (!iso) return '—'; const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? 'الآن' : m < 60 ? `قبل ${m} دقيقة` : m < 1440 ? `قبل ${Math.round(m / 60)} ساعة` : `قبل ${Math.round(m / 1440)} يوم`; };
const at = (iso) => (iso ? new Date(iso).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const dur = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} دقيقة` : m < 1440 ? `${Math.floor(m / 60)} ساعة${m % 60 ? ` و${m % 60} دقيقة` : ''}` : `${Math.round(m / 1440)} يوم`; };
const isClient = (ctx) => ctx.companyType === 'client';
const ACTIVE = ['awaiting_acceptance', 'awaiting_assignment', 'assigned', 'to_loading', 'at_loading', 'loaded', 'to_delivery', 'at_site', 'on_hold'];
const HUMAN = { type: 'human', label: 'أبي أكلم موظف' };
const TICKET = (ref) => ({ type: 'human', label: 'فتح تذكرة مرتبطة', ...ref });
const EVENT_AR = { status: 'تغيّرت الحالة', gps: 'تحديث موقع', photo: 'صورة', delay: 'إبلاغ عن تأخير', note: 'ملاحظة', loaded: 'تم التحميل', delivered: 'تم التسليم', arrived: 'وصل' };

/** استخراج مراجع من النص: رحلة، طلب، تذكرة، رقم معدة/خزان */
function refsIn(ctx, text) {
  const up = String(text || '').toUpperCase();
  const r = {};
  const trip = up.match(/FA-TRP-\d+/); if (trip) r.trip = q.get('SELECT id FROM trips WHERE number = ?', trip[0])?.id;
  const order = up.match(/FA-ORD-\d+/); if (order) r.order = q.get('SELECT id FROM orders WHERE number = ?', order[0])?.id;
  const ticket = up.match(/T-\d{3,}/); if (ticket) r.ticket = ticket[0];
  if (isClient(ctx)) for (const tok of up.match(/[A-Z0-9][A-Z0-9-]{2,}/g) || []) {
    const a = q.get('SELECT id FROM assets WHERE company_id = ? AND code = ?', ctx.companyId, tok); if (a) { r.asset = a.id; break; }
    const t = q.get('SELECT id FROM tanks WHERE company_id = ? AND code = ?', ctx.companyId, tok); if (t) { r.tank = t.id; break; }
  }
  return r;
}

/* ================================================================== */
/* الإجابات                                                            */
/* ================================================================== */
function tripFor(ctx, th, refs) {
  let id = refs.trip || (th.context_type === 'trip' ? th.context_id : null);
  const orderId = refs.order || (th.context_type === 'order' ? th.context_id : null);
  if (!id && orderId) id = q.get("SELECT id FROM trips WHERE order_id = ? ORDER BY CASE WHEN status IN ('cancelled','rejected') THEN 1 ELSE 0 END, created_at DESC LIMIT 1", orderId)?.id;
  const own = isClient(ctx) ? 't.company_id = ?' : 't.carrier_id = ?';
  if (!id) id = q.get(`SELECT t.id FROM trips t WHERE ${own} AND t.status IN (${ACTIVE.map(() => '?').join(',')}) ORDER BY t.window_end`, ctx.companyId, ...ACTIVE)?.id;
  if (!id) return { order: orderId ? q.get(`SELECT * FROM orders WHERE id = ? AND ${isClient(ctx) ? 'company_id' : 'carrier_id'} = ?`, orderId, ctx.companyId) : null };
  const t = q.get(`SELECT t.*, o.number order_number, o.project_id, o.quantity_ml, o.product, ca.name_ar carrier_name, cl.name_ar client_name, v.plate, d.name driver_name, d.phone driver_phone,
      (SELECT GROUP_CONCAT(s.name, '، ') FROM trip_stops ts JOIN sites s ON s.id = ts.site_id WHERE ts.trip_id = t.id) sites
    FROM trips t JOIN orders o ON o.id = t.order_id JOIN companies ca ON ca.id = t.carrier_id JOIN companies cl ON cl.id = t.company_id LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN drivers d ON d.id = t.driver_id
    WHERE t.id = ? AND ${own}`, id, ctx.companyId);
  if (t && ctx.scoped && !ctx.inScope(t.project_id)) return { denied: true };
  return { trip: t };
}

function answerTrip(ctx, th, refs) {
  if (isClient(ctx) && !ctx.can('order.view')) return { text: 'صلاحيات حسابك لا تشمل عرض الطلبات والرحلات. تقدر تطلبها من مدير حساب شركتك، أو أحولك لموظف الدعم.', actions: [HUMAN] };
  const { trip: t, order, denied } = tripFor(ctx, th, refs);
  if (denied) return { text: 'هذه الرحلة خارج نطاق صلاحيتك (فرع أو مشروع آخر).', actions: [HUMAN] };
  if (!t && order) return { text: `الطلب ${order.number} ما له رحلة نشطة حاليًا. حالته: ${order.status === 'pending_carrier' ? 'بانتظار قبول الناقل' : order.status}.`, actions: [{ type: 'link', label: 'فتح الطلبات', to: '/trips' }, HUMAN] };
  if (!t) return { text: 'ما لقيت رحلة نشطة باسم شركتك الآن. إذا عندك رقم الرحلة أو الطلب اكتبه (مثل FA-TRP-000123) وأشيّك عليه.', actions: [{ type: 'link', label: 'كل الرحلات', to: '/trips' }, HUMAN], suggestions: ['أبي أكلم موظف'] };
  const ev = q.get('SELECT * FROM trip_events WHERE trip_id = ? ORDER BY id DESC LIMIT 1', t.id);
  const pos = q.get('SELECT lat, lng, received_at FROM trip_events WHERE trip_id = ? AND lat IS NOT NULL ORDER BY id DESC LIMIT 1', t.id);
  const lastAt = ev?.received_at || t.delivered_at || t.loaded_at || t.assigned_at || t.accepted_at || t.created_at;
  const lastWhat = ev ? (ev.to_status ? `تغيّرت الحالة إلى «${TRIP_STATUS_AR[ev.to_status] || ev.to_status}»` : EVENT_AR[ev.type] || ev.type) + (ev.note ? ` — ${ev.note}` : '') : 'إنشاء الرحلة';
  const late = ACTIVE.includes(t.status) && t.window_end && t.window_end < now();
  const lines = [['الحالة', TRIP_STATUS_AR[t.status] || t.status], ['آخر تحديث', `${lastWhat} · ${at(lastAt)} (${ago(lastAt)})`],
    [isClient(ctx) ? 'الناقل' : 'العميل', isClient(ctx) ? t.carrier_name : t.client_name], ['الصهريج والسائق', t.plate ? `${t.plate}${t.driver_name ? ' · ' + t.driver_name : ''}` : 'لم يُسند بعد'],
    ['موعد التسليم', t.window_start ? `${at(t.window_start)} ← ${at(t.window_end)}` : at(t.planned_end)], ['الكمية', `${L(t.quantity_ml)?.toLocaleString('en-US')} لتر ${PRODUCTS[t.product] || ''}`], ['الموقع', t.sites || '—']];
  if (pos) lines.push(['آخر موقع مسجّل', `${at(pos.received_at)} · ${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}`]);
  const card = { title: `رحلة ${t.number} · طلب ${t.order_number}`, tone: late ? 'bad' : ACTIVE.includes(t.status) ? 'info' : 'good', lines,
    note: late ? `⚠️ متأخرة عن نهاية نافذة التسليم بـ ${dur(Date.now() - new Date(t.window_end).getTime())}` : null };
  const text = `${t.status === 'delivered' || t.status === 'closed' ? 'رحلتك وصلت.' : late ? 'الرحلة متأخرة عن موعدها.' : 'هذا وضع رحلتك الحين:'} حالتها «${TRIP_STATUS_AR[t.status]}»، وآخر تحديث مسجّل ${ago(lastAt)}: ${lastWhat}.`;
  return { text, cards: [card], actions: [{ type: 'link', label: 'فتح الرحلة', to: `/trips/${t.id}` }, HUMAN], ref: { type: 'trip', id: t.id, label: t.number }, late };
}

function assetFor(ctx, th, refs) {
  const id = refs.asset || (th.context_type === 'asset' ? th.context_id : null);
  if (!id) return null;
  const a = q.get('SELECT a.*, p.code project_code FROM assets a LEFT JOIN projects p ON p.id = a.project_id WHERE a.id = ? AND a.company_id = ?', id, ctx.companyId);
  if (!a || (ctx.scoped && !ctx.inScope(a.project_id))) return null;
  return a;
}

function answerBalance(ctx, th, refs) {
  if (!isClient(ctx)) return { text: 'أرصدة المعدات خاصة بحسابات الشركات العميلة.', actions: [HUMAN] };
  if (!ctx.can('asset.view')) return { text: 'صلاحيات حسابك لا تشمل عرض أرصدة المعدات. اطلبها من مدير حساب شركتك.', actions: [HUMAN] };
  const a = assetFor(ctx, th, refs);
  if (!a) return { text: 'أي معدة تقصد؟ اكتب رقمها (مثل EX-336-01) أو افتح المساعد من صفحة المعدة، وأعرض لك آخر حركة على رصيدها.', actions: [{ type: 'link', label: 'أرصدة المعدات', to: '/balances' }],
    suggestions: q.all('SELECT code FROM assets WHERE company_id = ? AND balance_ml IS NOT NULL ORDER BY code LIMIT 3', ctx.companyId).map((x) => `رصيد ${x.code}`) };
  const moves = q.all('SELECT m.*, u.name user_name, f.number fueling_number FROM asset_balance_moves m LEFT JOIN users u ON u.id = m.created_by LEFT JOIN fuelings f ON f.id = m.ref_id WHERE m.asset_id = ? ORDER BY m.created_at DESC, m.rowid DESC LIMIT 3', a.id);
  const pendingImport = q.get("SELECT * FROM import_jobs WHERE company_id = ? AND kind = 'balances' AND status = 'checked' AND errors_json LIKE ? ORDER BY created_at DESC LIMIT 1", ctx.companyId, `%"${a.code}"%`);
  const uncommitted = q.get("SELECT * FROM import_jobs WHERE company_id = ? AND kind = 'balances' AND status = 'checked' AND created_at > ? ORDER BY created_at DESC LIMIT 1", ctx.companyId, moves[0]?.created_at || '0');
  const rejected = q.get("SELECT number, created_at, reject_reason FROM fuelings WHERE asset_id = ? AND status = 'rejected' ORDER BY created_at DESC LIMIT 1", a.id);
  const m = moves[0];
  const lines = [['الرصيد الحالي', a.balance_ml == null ? 'غير مسجل (التزويد غير مقيد برصيد)' : `${L(a.balance_ml).toLocaleString('en-US')} لتر`]];
  if (m) lines.push(['آخر حركة', `${MOVE_AR[m.kind] || m.kind}: ${m.before_ml == null ? '—' : L(m.before_ml)} ← ${L(m.after_ml)} لتر`], ['الوقت والمنفّذ', `${at(m.created_at)} · ${m.user_name || '—'}`], ['الحالة', 'معتمدة ومطبّقة'], ['السبب / المرجع', m.reason || m.fueling_number || '—']);
  const notes = [];
  if (pendingImport) notes.push(`ملف أرصدة (${pendingImport.no}) فيه خطأ على هذه المعدة ولم يُعتمد.`);
  else if (uncommitted) notes.push(`آخر ملف أرصدة (${uncommitted.no}) فُحص ${ago(uncommitted.created_at)} لكنه ما اعتُمد، فالتغييرات ما طُبقت.`);
  if (rejected) notes.push(`آخر تزويد مرفوض ${rejected.number}: ${rejected.reject_reason || '—'}`);
  const text = m ? `آخر حركة على رصيد ${a.code} كانت ${MOVE_AR[m.kind]} ${ago(m.created_at)}، والرصيد الحين ${a.balance_ml == null ? 'غير مسجل' : L(a.balance_ml) + ' لتر'}.${notes.length ? ' ' + notes.join(' ') : ''}`
    : `ما فيه أي حركة مسجلة على رصيد ${a.code} حتى الآن.${notes.length ? ' ' + notes.join(' ') : ''}`;
  return { text, cards: [{ title: `رصيد ${a.code} — ${a.name}`, lines, note: notes.join(' · ') || null, tone: notes.length ? 'warn' : 'info' }],
    actions: [{ type: 'link', label: 'تفاصيل المعدة وسجل الرصيد', to: `/assets/${a.id}` }, ...(pendingImport || uncommitted ? [{ type: 'download', label: 'ملف أخطاء الأرصدة', href: `/api/assist/imports/${(pendingImport || uncommitted).id}/errors.xlsx` }] : []), TICKET({ ref_type: 'asset', ref_id: a.id })],
    ref: { type: 'asset', id: a.id, label: a.code } };
}

const IMPORT_AR = { assets: 'استيراد المعدات', balances: 'رفع الأرصدة', drivers: 'استيراد السائقين', vehicles: 'استيراد المركبات' };
const IMPORT_PAGE = { assets: '/assets', balances: '/balances', drivers: '/drivers', vehicles: '/vehicles' };
function answerExcel(ctx, th, text) {
  const t = norm(text);
  const kind = /ارصد|رصيد/.test(t) ? 'balances' : /سايق|سواق|سائق/.test(t) ? 'drivers' : /مركب|صهاريج|سيار/.test(t) && !isClient(ctx) ? 'vehicles' : /معد/.test(t) ? 'assets' : null;
  const j = q.get(`SELECT * FROM import_jobs WHERE company_id = ?${kind ? ' AND kind = ?' : ''} ORDER BY (user_id = ?) DESC, created_at DESC LIMIT 1`, ...[ctx.companyId, ...(kind ? [kind] : []), ctx.userId]);
  if (!j) return { text: 'ما لقيت عملية رفع Excel مسجلة لحسابك. تأكد إنك رفعت الملف من صفحة الاستيراد (نموذج المنصة)، ولو ظهر لك خطأ قبل المعاينة صوّر الشاشة وأحولك لموظف.', actions: [HUMAN], article: true };
  const errs = JSON.parse(j.errors_json || '[]');
  const lines = [['العملية', `${IMPORT_AR[j.kind]} · ${j.no}`], ['الملف', j.filename || '—'], ['الوقت', `${at(j.created_at)} (${ago(j.created_at)})`],
    ['النتيجة', `${j.total} صف: ${j.ok} صالح${j.duplicate ? ` · ${j.duplicate} مكرر` : ''} · ${j.errors} مرفوض`], ['الحالة', j.status === 'committed' ? `اعتُمد ${j.committed_count ?? j.ok} سجل ${ago(j.committed_at)}` : 'فُحص ولم يُعتمد بعد']];
  const top = errs.slice(0, 5).map((e) => `الصف ${e.row}${e.ref ? ` (${e.ref})` : ''}: ${e.reason}`);
  const why = j.errors ? `السبب: ${[...new Set(errs.map((e) => e.reason.split('؛')[0]))].slice(0, 3).join('، ')}` : null;
  const msg = j.errors ? `آخر ملف (${j.no}) فيه ${j.errors} صف مرفوض${j.status === 'committed' ? ' واعتُمدت الصفوف الصحيحة فقط' : ' والملف ما اعتُمد'}. ${why}. نزّل ملف الأخطاء، صحّح الصفوف، وارفعه من جديد.`
    : j.status === 'committed' ? `آخر ملف (${j.no}) انرفع واعتُمد بنجاح (${j.committed_count ?? j.ok} سجل).` : `آخر ملف (${j.no}) سليم لكنه ما اعتُمد — افتح صفحة الاستيراد واضغط «اعتماد».`;
  return { text: msg, cards: [{ title: `عملية الاستيراد ${j.no}`, lines, note: top.length ? top.join('\n') : null, tone: j.errors ? 'warn' : 'good' }],
    actions: [...(j.errors ? [{ type: 'download', label: 'تنزيل ملف الأخطاء', href: `/api/assist/imports/${j.id}/errors.xlsx` }] : []), { type: 'link', label: 'صفحة الاستيراد', to: IMPORT_PAGE[j.kind] }, TICKET({ ref_type: 'import', ref_id: j.id })],
    ref: { type: 'import', id: j.id, label: j.no } };
}

function answerQr(ctx, th, refs) {
  if (!isClient(ctx)) return { text: 'رموز QR وشرائح NFC خاصة بمعدات وخزانات الشركات العميلة.', actions: [HUMAN] };
  if (!ctx.can('asset.view') && !ctx.can('inventory.view')) return { text: 'صلاحيات حسابك لا تشمل عرض المعدات.', actions: [HUMAN] };
  const tankId = refs.tank || (th.context_type === 'tank' ? th.context_id : null);
  if (tankId) {
    const t = q.get('SELECT t.*, s.project_id FROM tanks t JOIN sites s ON s.id = t.site_id WHERE t.id = ? AND t.company_id = ?', tankId, ctx.companyId);
    if (t && (!ctx.scoped || ctx.inScope(t.project_id))) {
      const c = q.get("SELECT * FROM qr_codes WHERE kind='tank' AND ref_id = ? ORDER BY issued_at DESC LIMIT 1", t.id);
      const lines = [['رمز QR', !c ? 'لم يصدر' : c.status === 'active' ? `نشط منذ ${at(c.issued_at)} · طُبع ${c.prints} مرة` : `معطّل: ${c.disable_reason}`]];
      return { text: !c ? `الخزان ${t.code} ما له رمز QR صادر — اطلب إصداره من صفحة الخزان.` : c.status === 'active' ? `رمز QR للخزان ${t.code} نشط ومربوط به. لو الجوال ما يفتحه، تأكد إن الملصق المطبوع هو الأحدث وإنك داخل بحساب الشركة.` : `رمز QR للخزان ${t.code} معطّل (${c.disable_reason}) — استخدم الملصق الجديد.`,
        cards: [{ title: `خزان ${t.code} — ${t.name}`, lines }], actions: [{ type: 'link', label: 'فتح الخزان', to: `/tanks/${t.id}` }, TICKET({ ref_type: 'tank', ref_id: t.id })], ref: { type: 'tank', id: t.id, label: t.code } };
    }
  }
  const a = assetFor(ctx, th, refs);
  if (!a) return { text: 'أي معدة أو خزان؟ اكتب الرقم (مثل EX-336-01 أو TNK-01) أو افتح المساعد من صفحة المعدة، وأشيّك على ربط الرمز والشريحة.', actions: [{ type: 'link', label: 'رموز QR', to: '/qr' }] };
  const c = q.get("SELECT * FROM qr_codes WHERE kind='asset' AND ref_id = ? ORDER BY issued_at DESC LIMIT 1", a.id);
  const tag = q.get('SELECT * FROM nfc_tags WHERE asset_id = ? ORDER BY CASE status WHEN \'active\' THEN 0 ELSE 1 END LIMIT 1', a.id);
  const rej = q.get("SELECT * FROM nfc_tag_events WHERE asset_id = ? AND result IN ('denied','unknown') ORDER BY at DESC LIMIT 1", a.id);
  const lines = [['رمز QR', !c ? 'لم يصدر' : c.status === 'active' ? `نشط ومربوط بالمعدة · طُبع ${c.prints} مرة` : `معطّل ${at(c.disabled_at)}: ${c.disable_reason}`],
    ['شريحة NFC', !tag ? 'لا توجد شريحة مربوطة' : `${tag.display_no} · ${TAG_STATUS_AR[tag.status]}`]];
  if (rej) lines.push(['آخر رفض مسجّل', `${at(rej.at)}: ${rej.reason || '—'}`]);
  if (a.status !== 'active') lines.push(['حالة المعدة', 'غير نشطة — التزويد موقوف']);
  const issues = [!c && 'ما فيه رمز QR صادر', c && c.status !== 'active' && 'رمز QR معطّل', !tag && 'ما فيه شريحة NFC مربوطة', tag && tag.status !== 'active' && `الشريحة ${TAG_STATUS_AR[tag.status]}`, a.status !== 'active' && 'المعدة غير نشطة', rej && `آخر محاولة رُفضت: ${rej.reason}`].filter(Boolean);
  return { text: issues.length ? `شيّكت على ${a.code}: ${issues.join('، ')}.` : `الرمز والشريحة للمعدة ${a.code} مربوطين وشغالين حسب السجل. لو المشكلة مستمرة افتح تذكرة مرتبطة بالمعدة.`,
    cards: [{ title: `${a.code} — ${a.name}`, lines, tone: issues.length ? 'warn' : 'good' }], actions: [{ type: 'link', label: 'فتح المعدة', to: `/assets/${a.id}` }, TICKET({ ref_type: 'asset', ref_id: a.id })], ref: { type: 'asset', id: a.id, label: a.code } };
}

function answerDocs(ctx, th, text) {
  const t = norm(text); const c = (x) => ctx.can(x);
  const all = isClient(ctx) ? [
    [/فاتور|ضريبي/, 'الفواتير الضريبية', '/invoices', c('finance.view')],
    [/تزويد|nfc|عمليات/, 'تقرير التزويد وعمليات NFC وQR', '/fuel/log', c('fueling.view')],
    [/موحد|شامل/, 'التقرير الموحد (الطلبات والرحلات والمالية)', '/reports/unified', c('report.view') || c('finance.view')],
    [/استهلاك|معدات/, 'تقرير استهلاك المعدات', '/equipment', c('asset.view')],
    [/رصيد|ارصد/, 'أرصدة المعدات وسجل حركاتها', '/balances', c('asset.view')],
    [/خزان|مخزون/, 'الخزانات والمخزون', '/tanks', c('inventory.view')],
    [/فرع|مشروع|ميزاني/, 'الفروع والمشاريع والميزانيات', '/budgets', c('report.view')],
    [/رحل|طلب/, 'الطلبات والرحلات', '/trips', c('order.view')],
    [/./, 'التقارير', '/reports', c('report.view') || c('inventory.view')],
  ] : [[/مستحق|كشف|فاتور/, 'كشف المستحقات', '/statement', true], [/رحل|طلب/, 'الطلبات والرحلات', '/trips', true], [/تقييم/, 'تقييمات العملاء', '/ratings', true]];
  const hits = all.filter(([re]) => re.test(t));
  const ok = hits.filter((x) => x[3]); const no = hits.filter((x) => !x[3]);
  const list = (ok.length ? ok : all.filter((x) => x[3])).slice(0, 4);
  if (!list.length) return { text: 'صلاحيات حسابك لا تشمل التقارير أو الفواتير. اطلبها من مدير حساب شركتك.', actions: [HUMAN] };
  return { text: `${ok.length ? 'تفضل، هذا المطلوب' : 'هذه التقارير المتاحة لك'} — كل تقرير فيه زر «تحميل Excel» بنفس الفلاتر.${no.length && !ok.length ? ` (${no[0][1]} خارج صلاحياتك)` : ''}`,
    actions: list.map(([, label, to]) => ({ type: 'link', label, to })) };
}

function answerModify(ctx, text) {
  const t = norm(text);
  const [what, to, label] = /رصيد/.test(t) ? ['تعديل الرصيد', '/balances', 'أرصدة المعدات'] : /صلاحي/.test(t) ? ['تغيير الصلاحيات', '/team', 'الفريق والصلاحيات'] : ['تعديل الطلب أو إلغاؤه', '/trips', 'الرحلات'];
  return { text: `${what} ما أقدر أسويه من المحادثة — يتم من صفحة «${label}» بصلاحيات حسابك وبالاعتماد المطلوب، ويُسجّل باسمك. لو ما عندك الصلاحية أو تحتاج مساعدة، أحولك لموظف.`, actions: [{ type: 'link', label, to }, HUMAN] };
}

function answerTicketStatus(ctx, refs) {
  const rows = q.all(`SELECT * FROM support_tickets WHERE company_id = ? AND user_id = ?${refs.ticket ? ' AND no = ?' : ''} ORDER BY created_at DESC LIMIT 3`, ctx.companyId, ctx.userId, ...(refs.ticket ? [refs.ticket] : []));
  if (!rows.length) return { text: 'ما عندك تذاكر مفتوحة. تبي أفتح لك تذكرة؟', actions: [HUMAN] };
  return { text: 'هذه تذاكرك الأخيرة:', cards: rows.map((r) => ({ title: `تذكرة ${r.no}`, lines: [['الموضوع', r.subject], ['الحالة', STATUS_AR[r.status]], ['آخر تحديث', ago(r.updated_at)]], tone: r.status === 'closed' ? 'good' : 'info' })),
    actions: [{ type: 'link', label: 'محادثاتي وتذاكري', to: '/support' }] };
}

/* ---------------- مقالات المساعدة المعتمدة ---------------- */
const ARTICLES = [
  ['art_trip', 'متابعة الرحلة وموعد الوصول', 'تظهر حالة كل رحلة لحظيًا في صفحة الرحلة مع آخر حدث من السائق. التأخير يُحسب من نهاية نافذة التسليم المتفق عليها. إذا تأخرت الرحلة يقدر الدعم يتواصل مع الناقل.', 'وين الصهريج الرحله موعد تاخر متاخر يوصل السائق', '/trips', 'الرحلات'],
  ['art_excel', 'رفع ملفات Excel وأسباب الرفض', 'استخدم نموذج المنصة دون تغيير العناوين. الأسباب الشائعة: رقم مكرر، مشروع أو فرع غير موجود، نوع وقود غير معروف، أو سعة غير رقمية. بعد المعاينة نزّل ملف الصفوف المرفوضة وصححها وارفعها مرة ثانية.', 'اكسل ملف رفع استيراد نموذج صفوف مرفوض', '/assets', 'المعدات والمركبات'],
  ['art_balance', 'لماذا لم يتغير رصيد المعدة؟', 'الرصيد يتغير فقط بعد الاعتماد: التعديل من صفحة المعدة بسبب، أو رفع ملف الأرصدة ثم «اعتماد». الخانة الفارغة في الملف تُبقي الرصيد، و0 يصفره. التزويد يخصم من الرصيد تلقائيًا.', 'رصيد الرصيد ما تعدل ما تغير انخصم', '/balances', 'أرصدة المعدات'],
  ['art_qr', 'رمز QR لا يفتح أو يعطي رسالة معطّل', 'كل ملصق مرتبط بمعدة أو خزان. إذا أُعيد إصدار الرمز يتوقف الملصق القديم — اطبع الأحدث. يجب أن تكون داخلًا بحساب الشركة وبصلاحية تشمل المشروع.', 'qr كيو ار باركود ملصق ما يفتح معطل', '/qr', 'رموز QR'],
  ['art_nfc', 'شريحة NFC لا تُقرأ', 'تأكد أن الشريحة «نشطة» ومربوطة بالمعدة. الشريحة الموقوفة أو المفقودة تُرفض. يمكن التزويد مؤقتًا عبر رمز QR للمعدة، واستبدال الشريحة من صفحة شرائح NFC.', 'شريحه nfc ان اف سي ما يقرا الكرت', '/nfc', 'شرائح NFC'],
  ['art_invoice', 'الفواتير الضريبية والتقارير', 'الفواتير الضريبية في «المالية ← الفواتير الضريبية» لمن لديه صلاحية المالية. كل تقرير في المنصة يُحمّل Excel بنفس الفلاتر.', 'فاتوره فواتير ضريبيه تقرير تقارير كشف', '/invoices', 'الفواتير'],
  ['art_order', 'طلب نقل جديد', 'من «النقل والطلبات ← طلب نقل جديد» اختر نقطة التحميل والكمية والموقع والموعد، وارفق مستند أرامكو، ثم اختر الناقل.', 'طلب جديد نقل اطلب ديزل ارامكو', '/orders/new', 'طلب نقل جديد'],
  ['art_users', 'إضافة مستخدم وتعديل الصلاحيات', 'مدير حساب الشركة يضيف المستخدمين ويحدد دورهم وفرعهم من «المستخدمون ← الفريق والصلاحيات». المساعد لا يغيّر الصلاحيات.', 'مستخدم صلاحيه صلاحيات اضافه موظف فرع', '/team', 'الفريق والصلاحيات'],
];
export function ensureArticles() {
  if (q.get('SELECT 1 FROM help_articles LIMIT 1')) return;
  for (const a of ARTICLES) q.run('INSERT INTO help_articles(id,title,body,keywords,link,link_label) VALUES (?,?,?,?,?,?)', ...a);
}
function searchArticles(text) {
  ensureArticles();
  const words = norm(text).split(' ').filter((w) => w.length > 2);
  return q.all('SELECT * FROM help_articles WHERE approved = 1').map((a) => ({ a, s: words.filter((w) => norm(a.keywords + ' ' + a.title).includes(w)).length })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s).map((x) => x.a);
}

/* ================================================================== */
/* المحادثات                                                           */
/* ================================================================== */
const STATUS_AR = { new: 'جديدة', in_progress: 'قيد المعالجة', waiting_customer: 'بانتظار ردك', closed: 'مغلقة' };
export const TICKET_STATUS_AR = { new: 'جديدة', in_progress: 'قيد المعالجة', waiting_customer: 'بانتظار العميل', closed: 'مغلقة' };
export const CATEGORY_AR = { trip: 'رحلة أو طلب', balance: 'أرصدة المعدات', import: 'رفع Excel', qr_nfc: 'QR وNFC', docs: 'تقارير وفواتير', other: 'استفسار عام' };
const PRIORITY_AR = { low: 'منخفضة', normal: 'عادية', high: 'عالية', urgent: 'عاجلة' };
const INTENT_CAT = { trip: 'trip', balance: 'balance', excel: 'import', qr: 'qr_nfc', docs: 'docs' };

function guardUser(ctx) {
  if (!ctx || !['client', 'carrier'].includes(ctx.companyType) || ctx.role === 'driver' || ctx.support) throw new HttpError(403, 'المساعد متاح لحسابات الشركات العميلة والناقلين');
}
function contextLabel(ctx, type, id) {
  if (type === 'trip') { const t = q.get(`SELECT number FROM trips WHERE id = ? AND (company_id = ? OR carrier_id = ?)`, id, ctx.companyId, ctx.companyId); return t && `رحلة ${t.number}`; }
  if (type === 'order') { const o = q.get('SELECT number FROM orders WHERE id = ? AND (company_id = ? OR carrier_id = ?)', id, ctx.companyId, ctx.companyId); return o && `طلب ${o.number}`; }
  if (type === 'asset') { const a = q.get('SELECT code FROM assets WHERE id = ? AND company_id = ?', id, ctx.companyId); return a && `معدة ${a.code}`; }
  if (type === 'tank') { const t = q.get('SELECT code FROM tanks WHERE id = ? AND company_id = ?', id, ctx.companyId); return t && `خزان ${t.code}`; }
  return null;
}
function addMsg(threadId, sender, body, payload, extra = {}) {
  const r = q.get('INSERT INTO chat_messages(thread_id,sender,author_id,body,payload_json,intent,attachment_name,attachment_path,attachment_type) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id',
    threadId, sender, extra.author_id || null, body, payload ? JSON.stringify(payload) : null, extra.intent || null, extra.attachment_name || null, extra.attachment_path || null, extra.attachment_type || null);
  q.run('UPDATE chat_threads SET updated_at = ? WHERE id = ?', now(), threadId);
  return r.id;
}
const shapeMsg = (m) => ({ id: m.id, sender: m.sender, body: m.body, intent: m.intent, created_at: m.created_at, author_name: m.author_name || null, ...(m.payload_json ? JSON.parse(m.payload_json) : {}),
  attachment: m.attachment_path ? { name: m.attachment_name, type: m.attachment_type, url: `/api/assist/attachments/${m.id}` } : null });
const SUGGEST = { client: ['وين طلبي؟', 'ليش رصيد المعدة ما تعدّل؟', 'ملف Excel ما انرفع', 'رمز QR ما يشتغل', 'أحتاج تقرير أو فاتورة', 'أبي أكلم موظف'],
  carrier: ['وين الرحلة؟', 'ملف Excel ما انرفع', 'أحتاج كشف المستحقات', 'أبي أكلم موظف'],
  trip: ['وين الصهريج؟', 'متى يوصل؟', 'أبي أكلم موظف'], order: ['وين طلبي؟', 'أبي أكلم موظف'], asset: ['ليش رصيد المعدة ما تعدّل؟', 'رمز QR أو الشريحة ما تشتغل', 'أبي أكلم موظف'], tank: ['رمز QR للخزان ما يشتغل', 'أبي أكلم موظف'] };

export function startThread(ctx, { context_type, context_id } = {}) {
  guardUser(ctx);
  const label = context_type && context_id ? contextLabel(ctx, context_type, context_id) : null;
  const id = uid('cht_'); const t = now();
  const branch = q.get('SELECT COALESCE(m.scope_branch_id, (SELECT branch_id FROM projects WHERE id = m.scope_project_id)) b FROM memberships m WHERE m.id = ?', ctx.membershipId)?.b || null;
  q.run('INSERT INTO chat_threads(id,company_id,user_id,membership_id,branch_id,context_type,context_id,context_label,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    id, ctx.companyId, ctx.userId, ctx.membershipId, branch, label ? context_type : null, label ? context_id : null, label, t, t);
  const first = ctx.userName.split(' ').filter((w) => !/^(م\.|د\.|أ\.)$/.test(w))[0] || '';
  addMsg(id, 'bot', label ? `هلا ${first}! أنا مساعد فيول آب. شايف إنك فاتح ${label} — وش تحتاج عنها؟` : `هلا ${first}! أنا مساعد فيول آب. أقدر أشيّك على طلباتك ورحلاتك${isClient(ctx) ? ' وأرصدة المعدات ورموز QR والشرائح' : ''} وملفات Excel، وأوصلك للتقارير، أو أحولك لموظف الدعم.`,
    { suggestions: SUGGEST[label ? context_type : ctx.companyType] || SUGGEST.client }, { intent: 'greet' });
  return thread(ctx, id);
}

function ownThread(ctx, id) {
  const th = q.get('SELECT * FROM chat_threads WHERE id = ? AND user_id = ? AND company_id = ?', id, ctx.userId, ctx.companyId);
  if (!th) throw new HttpError(404, 'المحادثة غير موجودة');
  return th;
}
export function thread(ctx, id) {
  guardUser(ctx); const th = ownThread(ctx, id);
  q.run('UPDATE chat_threads SET user_read_at = ? WHERE id = ?', now(), id);
  const ticket = th.ticket_id ? q.get('SELECT * FROM support_tickets WHERE id = ?', th.ticket_id) : null;
  return { ...th, ticket: ticket && { no: ticket.no, status: ticket.status, status_ar: STATUS_AR[ticket.status], live: !!ticket.live, priority_ar: PRIORITY_AR[ticket.priority] },
    messages: q.all('SELECT m.*, u.name author_name FROM chat_messages m LEFT JOIN users u ON u.id = m.author_id WHERE thread_id = ? ORDER BY id', id).map(shapeMsg) };
}
export function threads(ctx) {
  guardUser(ctx);
  return q.all(`SELECT th.*, t.no ticket_no, t.status ticket_status, (SELECT body FROM chat_messages WHERE thread_id = th.id ORDER BY id DESC LIMIT 1) last_body,
      (SELECT COUNT(*) FROM chat_messages WHERE thread_id = th.id AND sender = 'agent' AND created_at > COALESCE(th.user_read_at, '')) unread
    FROM chat_threads th LEFT JOIN support_tickets t ON t.id = th.ticket_id WHERE th.user_id = ? AND th.company_id = ? ORDER BY th.updated_at DESC LIMIT 50`, ctx.userId, ctx.companyId)
    .map((x) => ({ ...x, ticket_status_ar: x.ticket_status ? STATUS_AR[x.ticket_status] : null }));
}
export const unread = (ctx) => (['client', 'carrier'].includes(ctx.companyType) && !ctx.support ? q.get(`SELECT COUNT(*) n FROM chat_messages m JOIN chat_threads th ON th.id = m.thread_id
  WHERE th.user_id = ? AND th.company_id = ? AND m.sender IN ('agent','system') AND m.created_at > COALESCE(th.user_read_at, '')`, ctx.userId, ctx.companyId).n : 0);

/** متاح للدعم المباشر: موظف دعم أو أدمن نشط خلال آخر ٥ دقائق */
const liveAgents = () => q.get(`SELECT COUNT(*) n FROM login_sessions l WHERE l.role IN ('platform_admin','platform_ops','platform_support') AND l.ended_at IS NULL AND l.expires_at > ? AND l.last_seen_at > ?`,
  now(), new Date(Date.now() - 5 * 60e3).toISOString()).n;

function openTicket(ctx, th, { ref_type, ref_id, reason } = {}) {
  const open = th.ticket_id && q.get("SELECT * FROM support_tickets WHERE id = ? AND status <> 'closed'", th.ticket_id);
  if (open) return { text: `محادثتك محوّلة للدعم بالفعل — تذكرة ${open.no} (${STATUS_AR[open.status]}). اكتب هنا وتوصل للموظف مباشرة.`, ticket: open };
  const msgs = q.all("SELECT * FROM chat_messages WHERE thread_id = ? ORDER BY id", th.id);
  const lastUser = [...msgs].reverse().find((m) => m.sender === 'user' && m.body && detect(m.body) !== 'human') || [...msgs].reverse().find((m) => m.sender === 'user');
  const lastBot = [...msgs].reverse().find((m) => m.sender === 'bot' && m.intent && !['greet', 'human', 'unknown'].includes(m.intent));
  const lastPayload = lastBot?.payload_json ? JSON.parse(lastBot.payload_json) : {};
  const ref = ref_type ? { type: ref_type, id: ref_id } : lastPayload.ref || (th.context_type ? { type: th.context_type, id: th.context_id } : null);
  const refLabel = ref ? (ref.label || contextLabel(ctx, ref.type, ref.id)?.replace(/^(رحلة|طلب|معدة|خزان) /, '') || q.get('SELECT no FROM import_jobs WHERE id = ?', ref.id)?.no || null) : null;
  const category = INTENT_CAT[lastBot?.intent] || ({ trip: 'trip', order: 'trip', asset: 'balance', tank: 'qr_nfc', import: 'import' })[ref?.type] || 'other';
  const priority = lastPayload.late ? 'high' : category === 'trip' ? 'normal' : 'normal';
  const live = liveAgents() > 0;
  const no = 'T-' + (1000 + q.get("INSERT INTO counters(name,value) VALUES('ticket',1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value").value);
  const id = uid('tkt_'); const t = now();
  const due = new Date(Date.now() + ({ urgent: 1, high: 2, normal: 8, low: 24 }[priority]) * 3600e3).toISOString();
  const summary = [th.context_label && `فُتحت من ${th.context_label}`, lastBot?.body && `آخر رد للمساعد: ${lastBot.body}`, reason].filter(Boolean).join(' · ');
  q.run(`INSERT INTO support_tickets(id,no,thread_id,company_id,branch_id,user_id,category,priority,status,subject,summary,ref_type,ref_id,ref_label,live,created_at,updated_at,due_at) VALUES (?,?,?,?,?,?,?,?,'new',?,?,?,?,?,?,?,?,?)`,
    id, no, th.id, ctx.companyId, th.branch_id, ctx.userId, category, priority, (lastUser?.body || th.context_label || 'طلب تواصل مع الدعم').slice(0, 140), summary.slice(0, 1000), ref?.type || null, ref?.id || null, refLabel, live ? 1 : 0, t, t, due);
  q.run('UPDATE chat_threads SET ticket_id = ? WHERE id = ?', id, th.id);
  audit(ctx, 'support.ticket.open', 'support_ticket', id, { no, category, priority, ref });
  const tk = q.get('SELECT * FROM support_tickets WHERE id = ?', id);
  return { text: live ? `حوّلتك لموظف الدعم الآن ✅ رقم التذكرة ${no}. الموظف بيرد عليك هنا في نفس المحادثة.` : `فتحت لك تذكرة ${no} ✅ فريق الدعم بيرد عليك هنا في نفس المحادثة، ويوصلك إشعار أول ما يرد.`,
    cards: [{ title: `تذكرة ${no}`, lines: [['الحالة', STATUS_AR.new], ['التصنيف', CATEGORY_AR[category]], ['الأولوية', PRIORITY_AR[priority]], ...(refLabel ? [['السجل المرتبط', refLabel]] : [])], tone: 'info' }], ticket: tk };
}

/** رسالة من العميل: يرد المساعد، أو تُحوّل للموظف إن كانت المحادثة مع الدعم */
export function post(ctx, id, { text, action, ref_type, ref_id } = {}, file) {
  guardUser(ctx); const th = ownThread(ctx, id);
  const body = String(text || '').trim().slice(0, 2000);
  if (!body && !action && !file) throw new HttpError(400, 'اكتب رسالتك');
  if (body || file) addMsg(th.id, 'user', body || null, null, { author_id: ctx.userId, ...(file || {}) });
  const tk = th.ticket_id && q.get("SELECT * FROM support_tickets WHERE id = ? AND status <> 'closed'", th.ticket_id);
  const intent = action === 'human' ? 'human' : body ? detect(body) : null;
  if (tk && intent !== 'human') {
    // محادثة مع موظف الدعم: الرسالة تصل للموظف مباشرة
    q.run("UPDATE support_tickets SET updated_at = ?, status = CASE WHEN status = 'waiting_customer' THEN 'in_progress' ELSE status END WHERE id = ?", now(), tk.id);
    return thread(ctx, th.id);
  }
  if (!intent) return thread(ctx, th.id);
  const refs = refsIn(ctx, body);
  let r;
  try {
    r = intent === 'human' ? openTicket(ctx, th, { ref_type, ref_id }) : intent === 'trip' ? answerTrip(ctx, th, refs) : intent === 'balance' ? answerBalance(ctx, th, refs) : intent === 'excel' ? answerExcel(ctx, th, body)
      : intent === 'qr' ? answerQr(ctx, th, refs) : intent === 'docs' ? answerDocs(ctx, th, body) : intent === 'modify' ? answerModify(ctx, body) : intent === 'ticket' ? answerTicketStatus(ctx, refs)
      : intent === 'greet' ? { text: 'هلا والله! وش أقدر أخدمك فيه؟', suggestions: SUGGEST[th.context_type] || SUGGEST[ctx.companyType] }
      : intent === 'thanks' ? { text: 'العفو، بالخدمة دايم 🌷 إذا احتجت شي ثاني أنا هنا.' } : null;
  } catch (e) { r = { text: 'صار خطأ وأنا أجيب المعلومة. أقدر أحولك لموظف الدعم.', actions: [HUMAN] }; console.error('المساعد:', e.message); }
  if (!r || r.article) {
    const arts = searchArticles(body).slice(0, 2);
    if (!r) r = arts.length ? { text: `ما عندي بيانات مباشرة عن سؤالك، لكن هذا من مقالات المساعدة المعتمدة:` } : { text: 'المعلومة هذي مو متوفرة عندي. أقدر أفتح لك تذكرة ويرد عليك موظف الدعم هنا.', actions: [{ type: 'human', label: 'فتح تذكرة' }] };
    if (arts.length) r = { ...r, articles: arts.map((a) => ({ title: a.title, body: a.body, link: a.link, link_label: a.link_label })), actions: [...(r.actions || []), ...(r.actions?.some((x) => x.type === 'human') ? [] : [{ type: 'human', label: 'فتح تذكرة' }])] };
  }
  addMsg(th.id, 'bot', r.text, { cards: r.cards, actions: r.actions, suggestions: r.suggestions, articles: r.articles, ref: r.ref, late: r.late }, { intent: r.ticket ? 'human' : intent });
  return thread(ctx, th.id);
}

/* ---------------- سجل عمليات الاستيراد (للمساعد) ---------------- */
export function recordImport(ctx, kind, filename, summary, errors) {
  const id = uid('imp_');
  const no = 'IMP-' + (1000 + q.get("INSERT INTO counters(name,value) VALUES('import_job',1) ON CONFLICT(name) DO UPDATE SET value=value+1 RETURNING value").value);
  q.run('INSERT INTO import_jobs(id,no,company_id,user_id,kind,filename,total,ok,duplicate,errors,errors_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, no, ctx.companyId, ctx.userId, kind, filename || null,
    summary.total || 0, summary.ok || 0, summary.duplicate || 0, errors.length, JSON.stringify(errors.slice(0, 2000)), now());
  return id;
}
export function commitImport(ctx, kind, count) {
  const j = q.get("SELECT id FROM import_jobs WHERE company_id = ? AND user_id = ? AND kind = ? AND status = 'checked' ORDER BY created_at DESC LIMIT 1", ctx.companyId, ctx.userId, kind);
  if (j) q.run("UPDATE import_jobs SET status = 'committed', committed_at = ?, committed_count = ? WHERE id = ?", now(), count, j.id);
}
export async function importErrorsFile(ctx, id) {
  guardUser(ctx);
  const j = q.get('SELECT * FROM import_jobs WHERE id = ? AND company_id = ?', id, ctx.companyId); if (!j) throw new HttpError(404, 'العملية غير موجودة');
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('أخطاء الاستيراد', { views: [{ rightToLeft: true }] });
  ws.addRow([`${IMPORT_AR[j.kind]} ${j.no} — ${j.filename || ''}`]).font = { bold: true };
  const h = ws.addRow(['الصف في الملف', 'السجل', 'سبب الرفض']); h.font = { bold: true };
  for (const e of JSON.parse(j.errors_json || '[]')) ws.addRow([e.row, e.ref || '', e.reason]);
  [14, 22, 70].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  return { name: `أخطاء-${j.no}`, buf: Buffer.from(await wb.xlsx.writeBuffer()) };
}

/* ================================================================== */
/* صندوق الدعم في الأدمن                                                */
/* ================================================================== */
function inboxScope(ctx) {
  if (ctx.companyType !== 'platform') throw new HttpError(403, 'صندوق الدعم لفريق فيول آب');
  if (ctx.can('platform.view')) return null; // الأدمن: كل الشركات
  if (ctx.can('platform.support')) { // موظف الدعم: الشركات المسموح له بها
    const acc = q.all("SELECT company_id FROM support_access WHERE user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)", ctx.userId, now());
    return acc.some((a) => !a.company_id) ? null : acc.map((a) => a.company_id);
  }
  throw new HttpError(403, 'صندوق الدعم لفريق فيول آب');
}
const TSEL = `SELECT t.*, c.name_ar company_name, c.type company_type, b.name branch_name, u.name user_name, u.email user_email, a.name assignee_name
  FROM support_tickets t JOIN companies c ON c.id = t.company_id LEFT JOIN branches b ON b.id = t.branch_id JOIN users u ON u.id = t.user_id LEFT JOIN users a ON a.id = t.assigned_to`;
function overdue(t, nowMs = Date.now()) {
  if (t.status === 'closed') return false;
  if (!t.first_response_at && t.due_at && new Date(t.due_at).getTime() < nowMs) return true;
  return nowMs - new Date(t.created_at).getTime() > 72 * 3600e3;
}
const shapeTicket = (t) => ({ ...t, status_ar: TICKET_STATUS_AR[t.status], category_ar: CATEGORY_AR[t.category] || t.category, priority_ar: PRIORITY_AR[t.priority], overdue: overdue(t),
  ref_type_ar: { trip: 'رحلة', order: 'طلب', asset: 'معدة', tank: 'خزان', import: 'استيراد Excel' }[t.ref_type] || null,
  unread: q.get("SELECT COUNT(*) n FROM chat_messages WHERE thread_id = ? AND sender = 'user' AND id > COALESCE((SELECT MAX(id) FROM chat_messages WHERE thread_id = ? AND sender = 'agent'), 0)", t.thread_id, t.thread_id).n });

export function tickets(ctx, f = {}) {
  const sc = inboxScope(ctx); const w = ['1=1']; const p = [];
  if (sc) { w.push(`t.company_id IN (${sc.map(() => '?').join(',') || "''"})`); p.push(...sc); }
  if (f.company_id) { w.push('t.company_id = ?'); p.push(f.company_id); }
  if (f.assigned_to) { if (f.assigned_to === 'none') w.push('t.assigned_to IS NULL'); else { w.push('t.assigned_to = ?'); p.push(f.assigned_to === 'me' ? ctx.userId : f.assigned_to); } }
  if (f.from) { w.push('t.created_at >= ?'); p.push(new Date(f.from + 'T00:00:00+03:00').toISOString()); }
  if (f.to) { w.push('t.created_at <= ?'); p.push(new Date(f.to + 'T23:59:59.999+03:00').toISOString()); }
  const all = q.all(`${TSEL} WHERE ${w.join(' AND ')} ORDER BY CASE t.status WHEN 'new' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'waiting_customer' THEN 2 ELSE 3 END, CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.created_at DESC LIMIT 2000`, ...p).map(shapeTicket);
  const rows = all.filter((t) => (!f.status || t.status === f.status) && (!f.overdue || t.overdue));
  const fr = all.filter((t) => t.first_response_at), rs = all.filter((t) => t.resolved_at);
  const avg = (a, k) => (a.length ? Math.round(a.reduce((s, t) => s + (new Date(t[k]) - new Date(t.created_at)), 0) / a.length / 60000) : null);
  return { rows, kpis: { open: all.filter((t) => t.status !== 'closed').length, new: all.filter((t) => t.status === 'new').length, overdue: all.filter((t) => t.overdue).length,
    avg_first_response_min: avg(fr, 'first_response_at'), avg_resolution_min: avg(rs, 'resolved_at'), total: all.length } };
}

function getTicket(ctx, id) {
  const sc = inboxScope(ctx);
  const t = q.get(`${TSEL} WHERE t.id = ? OR t.no = ?`, id, id);
  if (!t || (sc && !sc.includes(t.company_id))) throw new HttpError(404, 'التذكرة غير موجودة');
  return t;
}
export function ticket(ctx, id) {
  const t = getTicket(ctx, id);
  const th = q.get('SELECT * FROM chat_threads WHERE id = ?', t.thread_id);
  const ref = !t.ref_type ? null : t.ref_type === 'trip' ? q.get('SELECT t.id, t.number, t.order_id FROM trips t WHERE t.id = ?', t.ref_id) : t.ref_type === 'order' ? { order_id: t.ref_id } : { id: t.ref_id };
  const open = !t.ref_type ? null : (t.ref_type === 'trip' || t.ref_type === 'order') && ctx.can('platform.view') ? { kind: 'admin', to: `/admin/orders/${ref.order_id}` }
    : { kind: 'enter', company_id: t.company_id, to: { trip: `/trips/${t.ref_id}`, order: '/trips', asset: `/assets/${t.ref_id}`, tank: `/tanks/${t.ref_id}`, import: '/assets' }[t.ref_type] };
  return { ...shapeTicket(t), context_label: th?.context_label, open_record: open,
    messages: q.all('SELECT m.*, u.name author_name FROM chat_messages m LEFT JOIN users u ON u.id = m.author_id WHERE thread_id = ? ORDER BY id', t.thread_id).map(shapeMsg),
    history: q.all("SELECT a.at, a.action, a.data_json, u.name by_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.entity = 'support_ticket' AND a.entity_id = ? ORDER BY a.id", t.id) };
}

export function reply(ctx, id, { text, status } = {}, file) {
  const t = getTicket(ctx, id);
  const body = String(text || '').trim();
  if (!body && !file) throw new HttpError(400, 'اكتب الرد');
  addMsg(t.thread_id, 'agent', body || null, null, { author_id: ctx.userId, ...(file || {}) });
  const st = status && TICKET_STATUS_AR[status] ? status : t.status === 'new' ? 'in_progress' : t.status;
  q.run('UPDATE support_tickets SET first_response_at = COALESCE(first_response_at, ?), status = ?, resolved_at = CASE WHEN ? = \'closed\' THEN ? ELSE NULL END, assigned_to = COALESCE(assigned_to, ?), updated_at = ? WHERE id = ?',
    now(), st, st, now(), ctx.userId, now(), t.id);
  if (st !== t.status) addMsg(t.thread_id, 'system', `تغيّرت حالة التذكرة ${t.no} إلى «${STATUS_AR[st]}»`);
  audit(ctx, 'support.ticket.reply', 'support_ticket', t.id, { status: st });
  notifyUser(t.company_id, t.user_id, `رد الدعم على تذكرتك ${t.no}`, (body || 'مرفق جديد').slice(0, 120), `/support?thread=${t.thread_id}`, `tkt-reply:${t.id}:${Date.now()}`);
  return ticket(ctx, t.id);
}

export function setTicket(ctx, id, { status, priority, assigned_to } = {}) {
  const t = getTicket(ctx, id); const changes = {};
  if (assigned_to !== undefined) {
    if (assigned_to && !q.get("SELECT 1 FROM memberships m JOIN companies c ON c.id = m.company_id WHERE m.user_id = ? AND c.type = 'platform' AND m.active = 1", assigned_to)) throw new HttpError(400, 'الموظف غير موجود');
    q.run('UPDATE support_tickets SET assigned_to = ?, updated_at = ? WHERE id = ?', assigned_to || null, now(), t.id); changes.assigned_to = [t.assigned_to, assigned_to || null];
  }
  if (priority && PRIORITY_AR[priority]) { q.run('UPDATE support_tickets SET priority = ?, updated_at = ? WHERE id = ?', priority, now(), t.id); changes.priority = [t.priority, priority]; }
  if (status && TICKET_STATUS_AR[status] && status !== t.status) {
    q.run("UPDATE support_tickets SET status = ?, resolved_at = CASE WHEN ? = 'closed' THEN ? ELSE NULL END, updated_at = ? WHERE id = ?", status, status, now(), now(), t.id); changes.status = [t.status, status];
    addMsg(t.thread_id, 'system', `تغيّرت حالة التذكرة ${t.no} إلى «${STATUS_AR[status]}»`);
    notifyUser(t.company_id, t.user_id, `تذكرتك ${t.no}: ${STATUS_AR[status]}`, t.subject.slice(0, 100), `/support?thread=${t.thread_id}`, `tkt-status:${t.id}:${status}:${Date.now()}`);
  }
  audit(ctx, 'support.ticket.update', 'support_ticket', t.id, changes);
  return ticket(ctx, t.id);
}

export const agents = () => q.all(`SELECT DISTINCT u.id, u.name, m.role FROM memberships m JOIN users u ON u.id = m.user_id JOIN companies c ON c.id = m.company_id
  WHERE c.type = 'platform' AND m.active = 1 AND m.role IN ('platform_admin','platform_ops','platform_support') ORDER BY u.name`);

/** المرفق: لصاحب المحادثة أو لفريق الدعم */
export function attachment(ctx, msgId) {
  const m = q.get('SELECT m.*, th.company_id, th.user_id FROM chat_messages m JOIN chat_threads th ON th.id = m.thread_id WHERE m.id = ?', msgId);
  if (!m?.attachment_path) throw new HttpError(404, 'المرفق غير موجود');
  if (ctx.companyType === 'platform') { const sc = inboxScope(ctx); if (sc && !sc.includes(m.company_id)) throw new HttpError(404, 'المرفق غير موجود'); }
  else if (m.user_id !== ctx.userId || m.company_id !== ctx.companyId) throw new HttpError(404, 'المرفق غير موجود');
  return m;
}
