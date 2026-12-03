// «سجل دخول المستخدمين» ونشاط المستخدم: كل إجراء يغيّر بيانات يُربط بجلسته (S-xxxx)،
// مع السجل المتأثر والقيمة قبل/بعد، وعمليات Excel بعدد السجلات وتفاصيل كل سجل.
// يُخفي كلمات المرور ورموز التحقق وأي قيم سرية.
import { q, L, HttpError } from '../db.js';
import { ROLE_LABELS } from '../auth.js';

/* ---------------- إخفاء القيم السرية ---------------- */
const SECRET = /pass(word)?|otp|token|secret|activation|verification_code|pin\b|api_?key|session|cookie|authorization|^code$/i;
export function sanitize(v, key = '') {
  if (v == null) return v;
  if (key && SECRET.test(key) && !(key === 'code' && typeof v === 'string' && /[A-Za-z]/.test(v))) return '••••';
  if (Array.isArray(v)) return v.map((x) => sanitize(x));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x, k)]));
  return v;
}
export const sanitizeJson = (s) => { if (!s) return s; try { return JSON.stringify(sanitize(JSON.parse(s))); } catch { return s; } };

/* ---------------- لقطات السجلات (قبل/بعد) ---------------- */
const lit = (v) => (v == null ? null : L(v));
const CAT = { heavy_equipment: 'معدة ثقيلة', generator: 'مولد', vehicle: 'مركبة', fixed: 'أصل ثابت' };
const ST = { active: 'نشطة', inactive: 'موقوفة', maintenance: 'صيانة', suspended: 'موقوفة' };
const assetSnap = (id) => { const a = q.get('SELECT a.*, p.code pc FROM assets a LEFT JOIN projects p ON p.id = a.project_id WHERE a.id = ?', id); return a && { _ref: a.code, _vehicle: a.category === 'vehicle',
  'الاسم': a.name, 'النوع': CAT[a.category], 'اللوحة/التسلسلي': a.plate_or_serial, 'المشروع': a.pc, 'الحالة': ST[a.status], 'سعة الخزان (لتر)': lit(a.tank_capacity_ml),
  'سقف العملية (لتر)': lit(a.per_tx_limit_ml), 'السقف اليومي (لتر)': lit(a.daily_limit_ml), 'السقف الشهري (لتر)': lit(a.monthly_limit_ml) }; };
const balanceSnap = (id) => { const a = q.get('SELECT code, balance_ml FROM assets WHERE id = ?', id); return a && { _ref: a.code, 'الرصيد (لتر)': lit(a.balance_ml) }; };
const vehicleSnap = (id) => { const v = q.get('SELECT * FROM vehicles WHERE id = ?', id); return v && { _ref: v.plate, 'اللوحة': v.plate, 'السعة (لتر)': lit(v.capacity_ml), 'الوقود': v.products, 'الوثائق حتى': v.docs_valid_until, 'الحالة': ST[v.status] || v.status }; };
const driverSnap = (id) => { const d = q.get('SELECT * FROM drivers WHERE id = ?', id); return d && { _ref: d.name, 'الاسم': d.name, 'الجوال': d.phone, 'الرخصة': d.license_no, 'انتهاء الرخصة': d.license_expiry, 'الحالة': ST[d.status] || d.status }; };
const memberSnap = (id) => { const m = q.get('SELECT m.*, u.name, b.name bn, p.code pc FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN branches b ON b.id = m.scope_branch_id LEFT JOIN projects p ON p.id = m.scope_project_id WHERE m.id = ?', id);
  return m && { _ref: m.name, 'الدور': ROLE_LABELS[m.role] || m.role, 'نطاق الفرع': m.bn || 'كل الفروع', 'نطاق المشروع': m.pc || '—', 'الحالة': m.suspended_at ? 'موقوف' : m.active ? 'نشط' : 'غير نشط' }; };
const poolSnap = (b) => { const p = q.get("SELECT bp.pool_ml, br.name FROM balance_pools bp LEFT JOIN branches br ON br.id = bp.branch_id WHERE bp.branch_id = ?", b || ''); return { _ref: p?.name || (b ? b : 'رصيد الشركة العام'), 'الرصيد العام (لتر)': lit(p?.pool_ml) }; };
const tankSnap = (id) => { const t = q.get('SELECT code FROM tanks WHERE id = ?', id); return t && { _ref: t.code }; };

/**
 * [الطريقة، المسار، {فئة، فعل، لقطة، مرجع، عناصر}]
 * الفئات: assets معدات · vehicles مركبات · balances أرصدة · transfer تحويل · excel رفع Excel · qr QR/NFC · users المستخدمون · tanks مخزون · orders طلبات · other
 */
const R = [
  ['POST', /^\/assets$/, { cat: 'assets', verb: (b, a) => (a?._vehicle ? 'أضاف مركبة' : 'أضاف معدة'), after: (m, req, res) => res?.id && assetSnap(res.id), entity: 'asset' }],
  ['PUT', /^\/assets\/([^/]+)$/, { cat: 'assets', verb: (b, a) => (b?.['الحالة'] !== a?.['الحالة'] && a?.['الحالة'] === 'موقوفة' ? 'أوقف المعدة' : a?._vehicle ? 'عدّل بيانات المركبة' : 'عدّل بيانات المعدة'), snap: (m) => assetSnap(m[1]), entity: 'asset' }],
  ['PUT', /^\/assets\/([^/]+)\/limits$/, { cat: 'assets', verb: 'عدّل حدود تعبئة المعدة', snap: (m) => assetSnap(m[1]), entity: 'asset' }],
  ['POST', /^\/assets\/([^/]+)\/move$/, { cat: 'assets', verb: 'نقل المعدة لمشروع آخر', snap: (m) => assetSnap(m[1]), entity: 'asset' }],
  ['PUT', /^\/assets\/([^/]+)\/balance$/, { cat: 'balances', verb: (b, a) => (b?.['الرصيد (لتر)'] == null ? 'أضاف رصيدًا للمعدة' : a?.['الرصيد (لتر)'] === 0 ? 'صفّر رصيد المعدة' : 'عدّل رصيد المعدة'), snap: (m) => balanceSnap(m[1]), entity: 'asset', unit: 'لتر' }],
  ['PUT', /^\/balances\/pool$/, { cat: 'balances', verb: 'عدّل الرصيد العام للفرع', snap: (m, req) => poolSnap(req.body?.branch_id), entity: 'branch', unit: 'لتر' }],
  ['POST', /^\/balances\/import\/commit$/, { cat: 'excel', verb: 'رفع تعديلات الأرصدة من Excel', entity: 'asset', items: (req, res) => (res?.applied || []).map((x) => ({ ref: x.code, before: { 'الرصيد (لتر)': lit(x.before_ml) }, after: { 'الرصيد (لتر)': lit(x.after_ml) } })), ref: (req, res) => res?.batch_id }],
  ['POST', /^\/assets\/import\/commit$/, { cat: 'excel', verb: 'استورد معدات من Excel', entity: 'asset', items: (req, res) => (res?.created || []).map((x) => ({ ref: x.code, after: assetSnap(x.id) })) }],
  ['POST', /^\/assets\/import\/update$/, { cat: 'excel', verb: 'حدّث معدات مكررة من Excel', entity: 'asset', items: (req, res) => (res?.updated || []).map((x) => ({ ref: x.code, changes: x.changes })) }],
  ['POST', /^\/carrier\/vehicles-import$/, { cat: 'excel', verb: 'استورد مركبات من Excel', entity: 'vehicle', when: (req) => req.query.commit === '1', items: (req, res) => res?.created_items || [] }],
  ['POST', /^\/carrier\/drivers-import$/, { cat: 'excel', verb: 'استورد سائقين من Excel', entity: 'driver', when: (req) => req.query.commit === '1', items: (req, res) => (res?.created || []).map((d) => ({ ref: d.name, after: { 'الاسم': d.name, 'الجوال': d.phone } })) }],
  ['POST', /^\/carrier\/vehicles$/, { cat: 'vehicles', verb: 'أضاف مركبة', after: (m, req, res) => res?.id && vehicleSnap(res.id), entity: 'vehicle' }],
  ['PUT', /^\/carrier\/vehicles\/([^/]+)$/, { cat: 'vehicles', verb: 'عدّل بيانات المركبة', snap: (m) => vehicleSnap(m[1]), entity: 'vehicle' }],
  ['DELETE', /^\/carrier\/vehicles\/([^/]+)$/, { cat: 'vehicles', verb: 'حذف مركبة', snap: (m) => vehicleSnap(m[1]), entity: 'vehicle' }],
  ['POST', /^\/carrier\/vehicles-bulk-status$/, { cat: 'vehicles', verb: 'غيّر حالة مركبات', entity: 'vehicle', items: (req) => (req.body?.ids || []).map((id) => ({ ref: q.get('SELECT plate FROM vehicles WHERE id = ?', id)?.plate || id, after: { 'الحالة': ST[req.body.status] || req.body.status } })) }],
  ['POST', /^\/carrier\/drivers$/, { cat: 'vehicles', verb: 'أضاف سائقًا', after: (m, req, res) => res?.id && driverSnap(res.id), entity: 'driver' }],
  ['PUT', /^\/carrier\/drivers\/([^/]+)$/, { cat: 'vehicles', verb: 'عدّل بيانات سائق', snap: (m) => driverSnap(m[1]), entity: 'driver' }],
  ['DELETE', /^\/carrier\/drivers\/([^/]+)$/, { cat: 'vehicles', verb: 'حذف سائقًا', snap: (m) => driverSnap(m[1]), entity: 'driver' }],
  ['POST', /^\/carrier\/drivers\/([^/]+)\/(status|code)$/, { cat: 'vehicles', verb: (b, a, m) => (m[2] === 'code' ? 'أعاد إصدار كود تفعيل سائق' : 'غيّر حالة سائق'), snap: (m) => driverSnap(m[1]), entity: 'driver' }],
  ['POST', /^\/cx\/requests$/, { cat: 'cx', verb: 'رفع طلبًا', entity: 'cx_request', ref: (req, res) => res?.no }],
  ['POST', /^\/cx\/requests\/([^/]+)\/decide$/, { cat: 'cx', verb: 'بتّ في طلب (موافقة/رفض/إرجاع)', entity: 'cx_request' }],
  ['PUT', /^\/cx\/requests\/([^/]+)$/, { cat: 'cx', verb: 'عدّل طلبًا', entity: 'cx_request' }],
  ['POST', /^\/cx\/requests\/([^/]+)\/(fulfil|fulfil-lines)$/, { cat: 'cx', verb: 'نفّذ طلبًا (صرف/تسليم)', entity: 'cx_request' }],
  ['POST', /^\/cx\/assets\/([^/]+)\/action$/, { cat: 'cx', verb: 'نفّذ حركة عهدة', entity: 'cx_asset', ref: (req, res) => res?.no }],
  ['POST', /^\/cx\/asset-moves\/([^/]+)\/confirm$/, { cat: 'cx', verb: 'أكد استلام عهدة / أبلغ عن اختلاف', entity: 'cx_asset' }],
  ['POST', /^\/cx\/moves$/, { cat: 'cx', verb: 'سجّل حركة مخزون', entity: 'cx_item', ref: (req, res) => res?.no }],
  ['POST', /^\/cx\/contracts\/([^/]+)\/send$/, { cat: 'cx', verb: 'أرسل عقدًا للطرف الآخر', entity: 'cx_contract' }],
  ['POST', /^\/cx\/import\/([a-z]+)\/commit$/, { cat: 'excel', verb: 'استورد عُهدًا/أصنافًا من Excel', entity: 'cx' }],
  ['POST', /^\/ops\/holds$/, { cat: 'ops', verb: 'أوقف أصلًا / سائقًا أو جدول إجازة', entity: 'ops', ref: (req, res) => res?.no }],
  ['PUT', /^\/ops\/holds\/([^/]+)$/, { cat: 'ops', verb: 'عدّل بيانات إيقاف', entity: 'ops' }],
  ['POST', /^\/ops\/holds\/([^/]+)\/cancel$/, { cat: 'ops', verb: 'ألغى سبب إيقاف', entity: 'ops' }],
  ['POST', /^\/ops\/requests$/, { cat: 'ops', verb: 'رفع طلب إعادة تفعيل', entity: 'ops', ref: (req, res) => res?.no }],
  ['POST', /^\/ops\/requests\/([^/]+)\/decide$/, { cat: 'ops', verb: 'بتّ في طلب إعادة تفعيل', entity: 'ops' }],
  ['POST', /^\/ops\/handovers$/, { cat: 'ops', verb: 'سجّل محضر تسليم / استلام', entity: 'ops', ref: (req, res) => res?.no }],
  ['PUT', /^\/ops\/grants\/([^/]+)$/, { cat: 'users', verb: 'عدّل صلاحيات العمليات التشغيلية لمستخدم', entity: 'membership' }],
  ['POST', /^\/ops\/consents$/, { cat: 'users', verb: 'أصدر إقرار جوال لموظف', entity: 'consent', ref: (req, res) => res?.no }],
  ['POST', /^\/wallet\/allocate$/, { cat: 'transfer', verb: 'حوّل رصيدًا بين الفروع', entity: 'wallet' }],
  ['POST', /^\/wallet\/topups$/, { cat: 'balances', verb: 'طلب شحن المحفظة', entity: 'wallet' }],
  ['POST', /^\/wallet\/withdraw$/, { cat: 'balances', verb: 'سحب من المحفظة', entity: 'wallet' }],
  ['POST', /^\/credit\/caps$/, { cat: 'transfer', verb: 'عدّل سقوف الآجل للفروع', entity: 'credit' }],
  ['POST', /^\/qr\/issue$/, { cat: 'qr', verb: 'أصدر رموز QR', entity: 'qr', items: (req) => (req.body?.items || []).map((i) => ({ ref: i.kind === 'tank' ? tankSnap(i.id)?._ref : assetSnap(i.id)?._ref })) }],
  ['GET', /^\/qr\/labels$/, { cat: 'qr', verb: 'طبع ملصقات QR', entity: 'qr', items: (req) => String(req.query.items || '').split(',').filter(Boolean).map((x) => { const [k, id] = x.split(':'); return { ref: k === 'tank' ? tankSnap(id)?._ref : assetSnap(id)?._ref }; }) }],
  ['POST', /^\/qr\/(asset|tank)\/([^/]+)\/disable$/, { cat: 'qr', verb: 'عطّل رمز QR وأصدر بديلًا', snap: (m) => (m[1] === 'tank' ? tankSnap(m[2]) : assetSnap(m[2])), entity: 'qr', diff: false }],
  ['POST', /^\/nfc-tags\/(batch|bind)$/, { cat: 'qr', verb: (b, a, m) => (m[1] === 'bind' ? 'ربط شريحة NFC بمعدة' : 'أصدر شرائح NFC'), entity: 'nfc' }],
  ['POST', /^\/nfc-tags\/([^/]+)\/([^/]+)$/, { cat: 'qr', verb: (b, a, m) => `${{ replace: 'استبدل', suspend: 'أوقف', activate: 'فعّل', reactivate: 'أعاد تفعيل', lost: 'سجّل فقد', damaged: 'سجّل تلف' }[m[2]] || 'عدّل'} شريحة NFC`, entity: 'nfc', ref: (req, res, m) => q.get('SELECT display_no FROM nfc_tags WHERE id = ?', m[1])?.display_no }],
  ['POST', /^\/team\/invite$/, { cat: 'users', verb: 'دعا مستخدمًا جديدًا', entity: 'user', ref: (req) => req.body?.email }],
  ['PUT', /^\/team\/([^/]+)$/, { cat: 'users', verb: 'عدّل صلاحيات المستخدم', snap: (m) => memberSnap(m[1]), entity: 'membership' }],
  ['POST', /^\/team\/([^/]+)\/(suspend|reactivate)$/, { cat: 'users', verb: (b, a, m) => (m[2] === 'suspend' ? 'أوقف حساب مستخدم' : 'أعاد تفعيل مستخدم'), snap: (m) => memberSnap(m[1]), entity: 'membership' }],
  ['POST', /^\/team\/invites\/([^/]+)\/revoke$/, { cat: 'users', verb: 'ألغى دعوة مستخدم', entity: 'user' }],
  ['POST', /^\/admin\/support-staff$/, { cat: 'users', verb: 'أضاف موظف دعم', entity: 'user', ref: (req) => req.body?.email }],
  ['POST', /^\/admin\/support-staff\/[^/]+\/access$/, { cat: 'users', verb: 'منح صلاحية وصول لموظف دعم', entity: 'support_access' }],
  ['PUT', /^\/admin\/support-access\/([^/]+)$/, { cat: 'users', verb: 'عدّل صلاحية وصول موظف دعم', entity: 'support_access', ref: (req, res, m) => m[1] }],
  ['POST', /^\/admin\/support-access\/([^/]+)\/(suspend|resume|revoke)$/, { cat: 'users', verb: (b, a, m) => ({ suspend: 'أوقف', resume: 'استأنف', revoke: 'سحب' }[m[2]]) + ' صلاحية وصول موظف دعم', entity: 'support_access', ref: (req, res, m) => m[1] }],
  ['POST', /^\/tanks\/transfer$/, { cat: 'tanks', verb: 'حوّل وقودًا بين خزانين', entity: 'tank' }],
  ['POST', /^\/tanks\/([^/]+)\/(count|opening)$/, { cat: 'tanks', verb: (b, a, m) => (m[2] === 'count' ? 'سجّل جرد خزان' : 'سجّل رصيدًا افتتاحيًا للخزان'), snap: (m) => tankSnap(m[1]), entity: 'tank', diff: false }],
  ['POST', /^\/tanks$/, { cat: 'tanks', verb: 'أضاف خزانًا', entity: 'tank', ref: (req) => req.body?.code }],
  ['POST', /^\/fuelings$/, { cat: 'tanks', verb: 'سجّل عملية تزويد', entity: 'fueling', ref: (req, res) => res?.number }],
  ['POST', /^\/fuelings\/([^/]+)\/correct$/, { cat: 'tanks', verb: 'صحّح عملية تزويد', entity: 'fueling', ref: (req, res) => res?.number }],
  ['POST', /^\/exceptions\/([^/]+)\/decide$/, { cat: 'tanks', verb: 'قرّر في استثناء/تسوية', entity: 'exception' }],
  ['POST', /^\/orders$/, { cat: 'orders', verb: 'أنشأ طلب نقل', entity: 'order', ref: (req, res) => res?.number || res?.order_number }],
  ['POST', /^\/trips\/([^/]+)\/cancel$/, { cat: 'orders', verb: 'ألغى رحلة', entity: 'trip', ref: (req, res, m) => q.get('SELECT number FROM trips WHERE id = ?', m[1])?.number }],
  ['POST', /^\/trips\/([^/]+)\/stops\/[^/]+\/confirm$/, { cat: 'orders', verb: 'أكّد استلام شحنة', entity: 'trip', ref: (req, res, m) => q.get('SELECT number FROM trips WHERE id = ?', m[1])?.number }],
  ['POST', /^\/orders\/([^/]+)\/reoffer$/, { cat: 'orders', verb: 'غيّر الناقل/أعاد عرض الطلب', entity: 'order', ref: (req, res, m) => q.get('SELECT number FROM orders WHERE id = ?', m[1])?.number }],
];
// طلبات لا تغيّر بيانات أو تُسجل في مكان آخر
const SKIP = /^\/(security\/2fa|auth\/2fa|public\/|webhooks\/|me\/notify-prefs|cx\/files|cx\/import\/[a-z]+\/check|ops\/files|tracking\/ingest|tracking\/alerts\/[^/]+\/ack|assist\/|admin\/tickets|auth\/|demo\/|support\/end|notifications\/read|fuelings\/authorize|assets\/import\/(check|rejected)|balances\/import\/(check|errors)|public\/)/;
export const CAT_AR = { assets: 'المعدات', vehicles: 'المركبات والسائقون', balances: 'الأرصدة', transfer: 'تحويل بين الفروع', excel: 'رفع Excel', qr: 'QR وNFC', users: 'المستخدمون والصلاحيات', ops: 'العمليات التشغيلية', cx: 'العُهد والطلبات', tanks: 'الخزانات والتزويد', orders: 'الطلبات والرحلات', other: 'أخرى' };

const clean = (o) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) : null);
function diff(b, a) {
  const B = clean(b) || {}, A = clean(a) || {};
  return [...new Set([...Object.keys(B), ...Object.keys(A)])].filter((k) => String(B[k] ?? '') !== String(A[k] ?? '')).map((k) => ({ field: k, from: B[k] ?? null, to: A[k] ?? null }));
}

/** وسيط: يسجل كل طلب يغيّر بيانات بعد نجاحه */
export function track(req, res, next) {
  const ctx = req.ctx;
  if (!ctx?.loginId || SKIP.test(req.path) || (req.method === 'GET' && !/^\/qr\/labels/.test(req.path)) || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const route = R.find(([m, re]) => m === req.method && re.test(req.path));
  const spec = route?.[2] || null; const mt = route ? req.path.match(route[1]) : null;
  if (spec?.when && !spec.when(req)) return next();
  let before = null; try { before = spec?.snap ? spec.snap(mt, req) : null; } catch {}
  const origJson = res.json.bind(res); let body;
  res.json = (b) => { body = b; return origJson(b); };
  res.on('finish', () => {
    if (res.statusCode >= 300) return;
    try {
      let after = null; try { after = spec?.snap ? spec.snap(mt, req) : spec?.after ? spec.after(mt, req, body) : null; } catch {}
      const changes = spec && spec.diff !== false && (before || after) ? diff(before, after) : [];
      const items = spec?.items ? sanitize(spec.items(req, body, mt)) : null;
      const verb = !spec ? `إجراء: ${req.method} ${req.path}` : typeof spec.verb === 'function' ? spec.verb(before, after, mt) : spec.verb;
      const ref = (spec?.ref && spec.ref(req, body, mt)) || after?._ref || before?._ref || null;
      let summary = `${verb}${ref ? ' ' + ref : ''}`;
      if (changes.length === 1) summary += ` من ${changes[0].from ?? '—'} إلى ${changes[0].to ?? '—'}${spec?.unit ? ' ' + spec.unit : ''}`;
      else if (changes.length > 1) summary += ` (${changes.length} حقول)`;
      if (items) summary += ` — ${items.length} سجل`;
      const detail = !spec || (!changes.length && !items && !after) ? sanitize(req.body || {}) : null;
      q.run(`INSERT INTO activity_log(login_id,user_id,company_id,role,support_id,action,category,entity,ref,summary,changes_json,items_json,items_count,method,path) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ctx.loginId, ctx.userId, ctx.companyId, ctx.role, ctx.supportId || null, verb, spec?.cat || 'other', spec?.entity || null, ref ? String(ref) : null, summary,
        JSON.stringify(changes.length ? changes : detail && Object.keys(detail).length ? [{ field: 'البيانات', from: null, to: JSON.stringify(detail).slice(0, 600) }] : after && !before ? diff(null, after) : []),
        items ? JSON.stringify(items) : null, items ? items.length : null, req.method, req.originalUrl.replace(/([?&])token=[^&]*/, '$1token=…').slice(0, 300));
    } catch (e) { console.error('سجل النشاط:', e.message); }
  });
  next();
}

/* ================================================================== */
/* التقرير                                                             */
/* ================================================================== */
/** من يرى ماذا: مدير الشركة الرئيسي (شركته فقط)، والأدمن (الكل) */
export function scopeOf(ctx) {
  if (ctx.can('platform.view') && ctx.companyType === 'platform') return { admin: true };
  if (['client_admin', 'carrier_admin'].includes(ctx.role) && !ctx.scoped && !ctx.support) return { companyId: ctx.companyId };
  throw new HttpError(403, 'سجل دخول المستخدمين متاح لمدير الشركة الرئيسي');
}
const riyadh = (d, end) => new Date(d + (end ? 'T23:59:59.999+03:00' : 'T00:00:00+03:00')).toISOString();
const IDLE_MIN = 5;
export const KIND_AR = { password: 'بريد وكلمة مرور', demo: 'وضع العرض', switch: 'تبديل الحساب', driver: 'جوال وكود السائق', invite: 'قبول دعوة', support: 'دخول دعم لحساب العميل' };
const END_AR = { logout: 'سجّل الخروج', switched: 'بدّل الحساب', expired: 'انتهت الجلسة', access_revoked: 'سُحبت صلاحية الدعم', ended_by_admin: 'أنهاها الأدمن' };

function status(s, t = Date.now()) {
  const iso = new Date(t).toISOString();
  if (s.ended_at) return { status: s.end_reason === 'logout' || s.end_reason === 'switched' ? 'logged_out' : 'ended', status_ar: END_AR[s.end_reason] || 'انتهت الجلسة', status_at: s.ended_at };
  if (s.expires_at < iso) return { status: 'ended', status_ar: 'انتهت الجلسة', status_at: s.expires_at };
  const idle = (t - new Date(s.last_seen_at).getTime()) / 60000;
  if (idle <= IDLE_MIN) return { status: 'active', status_ar: 'نشط الآن', status_at: s.last_seen_at };
  const ago = idle < 60 ? `${Math.round(idle)} دقيقة` : idle < 1440 ? `${Math.round(idle / 60)} ساعة` : `${Math.round(idle / 1440)} يوم`;
  return { status: 'idle', status_ar: `غير نشط منذ ${ago}`, status_at: s.last_seen_at };
}

function sessionWhere(sc, f) {
  const w = ['1=1']; const p = [];
  if (sc.companyId) { w.push('l.company_id = ?'); p.push(sc.companyId); } else if (f.company_id) { w.push('l.company_id = ?'); p.push(f.company_id); }
  if (f.branch_id) { w.push('l.branch_id = ?'); p.push(f.branch_id); }
  if (f.user_id) { w.push('l.user_id = ?'); p.push(f.user_id); }
  if (f.role) { w.push('l.role = ?'); p.push(f.role); }
  if (f.from) { w.push('l.started_at >= ?'); p.push(riyadh(f.from)); }
  if (f.to) { w.push('l.started_at <= ?'); p.push(riyadh(f.to, true)); }
  if (f.session) { w.push('l.no = ?'); p.push(f.session); }
  return { sql: w.join(' AND '), p };
}
const SESSION_SELECT = `SELECT l.*, u.name user_name, u.email user_email, c.name_ar company_name, c.type company_type, b.name branch_name,
    ss.reason support_reason, (SELECT COUNT(*) FROM activity_log a WHERE a.login_id = l.id) actions
  FROM login_sessions l JOIN users u ON u.id = l.user_id LEFT JOIN companies c ON c.id = l.company_id LEFT JOIN branches b ON b.id = l.branch_id LEFT JOIN support_sessions ss ON ss.id = l.support_id`;
const shapeSession = (s) => ({ ...s, user_agent: undefined, role_ar: ROLE_LABELS[s.role] || s.role, kind_ar: KIND_AR[s.kind] || s.kind, ...status(s),
  is_support: !!s.support_id, who_ar: s.support_id ? `${s.user_name} (دعم فيول آب)` : s.user_name });

export function sessions(ctx, f = {}) {
  const sc = scopeOf(ctx); const w = sessionWhere(sc, f);
  let rows = q.all(`${SESSION_SELECT} WHERE ${w.sql} ORDER BY l.started_at DESC LIMIT ${f.all ? 20000 : 1000}`, ...w.p).map(shapeSession);
  if (f.status) rows = rows.filter((r) => r.status === f.status);
  if (f.category) { const ids = new Set(q.all(`SELECT DISTINCT login_id FROM activity_log WHERE category = ?`, f.category).map((x) => x.login_id)); rows = rows.filter((r) => ids.has(r.id)); }
  return rows;
}

export function session(ctx, id) {
  const sc = scopeOf(ctx);
  const s = q.get(`${SESSION_SELECT} WHERE l.id = ? OR l.no = ?`, id, id);
  if (!s || (sc.companyId && s.company_id !== sc.companyId)) throw new HttpError(404, 'الجلسة غير موجودة');
  return { ...shapeSession(s), user_agent: s.user_agent, activity: actionsOf({ login_id: s.id }) };
}

function actionsOf(where, args = []) {
  const w = []; const p = [];
  if (where.login_id) { w.push('a.login_id = ?'); p.push(where.login_id); }
  if (where.sql) { w.push(where.sql); p.push(...args); }
  return q.all(`SELECT a.*, u.name user_name, l.no session_no, l.branch_id, b.name branch_name, c.name_ar company_name, ss.reason support_reason
      FROM activity_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN login_sessions l ON l.id = a.login_id LEFT JOIN branches b ON b.id = l.branch_id
      LEFT JOIN companies c ON c.id = a.company_id LEFT JOIN support_sessions ss ON ss.id = a.support_id
      WHERE ${w.join(' AND ') || '1=1'} ORDER BY a.at, a.id`, ...p).map((a) => ({ ...a, role_ar: ROLE_LABELS[a.role] || a.role, category_ar: CAT_AR[a.category] || a.category,
    who_ar: a.support_id ? `${a.user_name} (دعم فيول آب)` : a.user_name, changes: JSON.parse(a.changes_json || '[]'), items: a.items_json ? JSON.parse(a.items_json) : null, changes_json: undefined, items_json: undefined }));
}

export function actions(ctx, f = {}) {
  const sc = scopeOf(ctx); const w = []; const p = [];
  if (sc.companyId) { w.push('a.company_id = ?'); p.push(sc.companyId); } else if (f.company_id) { w.push('a.company_id = ?'); p.push(f.company_id); }
  if (f.branch_id) { w.push('l.branch_id = ?'); p.push(f.branch_id); }
  if (f.user_id) { w.push('a.user_id = ?'); p.push(f.user_id); }
  if (f.role) { w.push('a.role = ?'); p.push(f.role); }
  if (f.category) { w.push('a.category = ?'); p.push(f.category); }
  if (f.from) { w.push('a.at >= ?'); p.push(riyadh(f.from)); }
  if (f.to) { w.push('a.at <= ?'); p.push(riyadh(f.to, true)); }
  if (f.session) { w.push('l.no = ?'); p.push(f.session); }
  return actionsOf({ sql: w.join(' AND ') || '1=1' }, p).reverse();
}

export function attempts(ctx, f = {}) {
  const sc = scopeOf(ctx); const w = ['1=1']; const p = [];
  if (sc.companyId) { w.push('(t.company_id = ? OR t.user_id IN (SELECT user_id FROM memberships WHERE company_id = ?))'); p.push(sc.companyId, sc.companyId); }
  else if (f.company_id) { w.push('t.company_id = ?'); p.push(f.company_id); }
  if (f.user_id) { w.push('t.user_id = ?'); p.push(f.user_id); }
  if (f.from) { w.push('t.at >= ?'); p.push(riyadh(f.from)); }
  if (f.to) { w.push('t.at <= ?'); p.push(riyadh(f.to, true)); }
  if (f.result) { w.push('t.result = ?'); p.push(f.result); }
  return q.all(`SELECT t.*, u.name user_name, c.name_ar company_name, l.no session_no FROM login_attempts t LEFT JOIN users u ON u.id = t.user_id LEFT JOIN companies c ON c.id = t.company_id LEFT JOIN login_sessions l ON l.id = t.login_id
      WHERE ${w.join(' AND ')} ORDER BY t.at DESC LIMIT 2000`, ...p).map((t) => ({ ...t, result_ar: t.result === 'success' ? 'ناجحة' : 'فاشلة', method_ar: { password: 'بريد وكلمة مرور', demo: 'وضع العرض', driver_code: 'جوال وكود السائق' }[t.method] || t.method }));
}

/** خيارات الفلاتر حسب النطاق */
export function options(ctx) {
  const sc = scopeOf(ctx);
  const cw = sc.companyId ? 'WHERE l.company_id = ?' : ''; const cp = sc.companyId ? [sc.companyId] : [];
  return {
    admin: !!sc.admin,
    companies: sc.admin ? q.all("SELECT id, name_ar, type FROM companies ORDER BY type, name_ar") : [],
    branches: q.all(`SELECT id, name, company_id FROM branches ${sc.companyId ? 'WHERE company_id = ?' : ''} ORDER BY name`, ...cp),
    users: q.all(`SELECT DISTINCT u.id, u.name FROM login_sessions l JOIN users u ON u.id = l.user_id ${cw} ORDER BY u.name`, ...cp),
    roles: [...new Set(q.all(`SELECT DISTINCT l.role FROM login_sessions l ${cw}`, ...cp).map((r) => r.role).filter(Boolean))].map((r) => ({ key: r, label: ROLE_LABELS[r] || r })),
    categories: Object.entries(CAT_AR).map(([key, label]) => ({ key, label })),
  };
}
