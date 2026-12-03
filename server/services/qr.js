// رموز QR للمعدات والخزانات: رمز عشوائي مرتبط بالسجل (لا يحمل بيانات)، يُطبع على ملصق،
// ويفتح السجل عند المسح وفق صلاحية المستخدم. يمكن تعطيل الرمز وإصدار بديل وإعادة الطباعة.
import crypto from 'node:crypto';
import { q, tx, uid, now, audit, HttpError, L } from '../db.js';
import { PRODUCTS } from './documents.js';

const KIND_AR = { asset: 'معدة', tank: 'خزان' };
const token = () => crypto.randomBytes(9).toString('base64url'); // 12 حرفًا

/** السجل المرتبط مع مشروعه (للصلاحيات) */
export function target(ctx, kind, refId) {
  const r = kind === 'asset'
    ? q.get('SELECT a.id, a.code, a.name, a.project_id, a.site_id, a.fuel_type product, a.status, p.code project_code, s.name site_name FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN sites s ON s.id = a.site_id WHERE a.id = ? AND a.company_id = ?', refId, ctx.companyId)
    : kind === 'tank'
      ? q.get('SELECT t.id, t.code, t.name, s.project_id, t.site_id, t.product, t.mobile, p.code project_code, s.name site_name FROM tanks t JOIN sites s ON s.id = t.site_id LEFT JOIN projects p ON p.id = s.project_id WHERE t.id = ? AND t.company_id = ?', refId, ctx.companyId)
      : null;
  if (!r) throw new HttpError(404, kind === 'tank' ? 'الخزان غير موجود' : 'المعدة غير موجودة');
  if (ctx.scoped && !ctx.inScope(r.project_id)) throw new HttpError(403, `هذا ${KIND_AR[kind]} خارج صلاحيتك`);
  return r;
}

const active = (kind, refId) => q.get("SELECT * FROM qr_codes WHERE kind = ? AND ref_id = ? AND status = 'active'", kind, refId);

/** إصدار رمز للسجل (أو إعادة الرمز النشط إن وُجد) */
export function issue(ctx, kind, refId) {
  target(ctx, kind, refId);
  const cur = active(kind, refId); if (cur) return { ...cur, existing: true };
  const id = uid('qr_'), t = token();
  q.run('INSERT INTO qr_codes(id,company_id,kind,ref_id,token,issued_by) VALUES (?,?,?,?,?,?)', id, ctx.companyId, kind, refId, t, ctx.userId);
  audit(ctx, 'qr.issue', kind, refId, { qr: id });
  return q.get('SELECT * FROM qr_codes WHERE id = ?', id);
}

export function issueMany(ctx, items) {
  if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'اختر معدات أو خزانات');
  if (items.length > 500) throw new HttpError(400, 'الحد الأقصى 500 رمز في الدفعة');
  return tx(() => items.map((i) => issue(ctx, i.kind, i.id)));
}

/** تعطيل الرمز الحالي (فقد/تلف) وإصدار رمز جديد فورًا؛ الرمز القديم لا يفتح شيئًا بعدها */
export function disable(ctx, kind, refId, { reason, reissue = true } = {}) {
  if (!reason) throw new HttpError(400, 'سبب التعطيل مطلوب');
  target(ctx, kind, refId);
  return tx(() => {
    const cur = active(kind, refId);
    if (cur) q.run("UPDATE qr_codes SET status = 'disabled', disabled_by = ?, disabled_at = ?, disable_reason = ? WHERE id = ?", ctx.userId, now(), reason, cur.id);
    audit(ctx, 'qr.disable', kind, refId, { qr: cur?.id, reason });
    return { disabled: cur?.id || null, issued: reissue ? issue(ctx, kind, refId) : null };
  });
}

/** قائمة السجلات مع حالة رمزها لشاشة الإدارة والطباعة الجماعية */
export function list(ctx, { kind = 'asset', project_id, q: s } = {}) {
  const rows = kind === 'tank'
    ? q.all(`SELECT t.id, t.code, t.name, s.project_id, p.code project_code, s.name site_name, t.product, t.mobile FROM tanks t JOIN sites s ON s.id = t.site_id LEFT JOIN projects p ON p.id = s.project_id WHERE t.company_id = ? ORDER BY t.code`, ctx.companyId)
    : q.all(`SELECT a.id, a.code, a.name, a.project_id, p.code project_code, s.name site_name, a.fuel_type product FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN sites s ON s.id = a.site_id WHERE a.company_id = ? ORDER BY a.code`, ctx.companyId);
  const term = String(s || '').trim().toLowerCase();
  return rows.filter((r) => (!ctx.scoped || ctx.inScope(r.project_id)) && (!project_id || r.project_id === project_id) && (!term || `${r.code} ${r.name}`.toLowerCase().includes(term)))
    .map((r) => {
      const c = active(kind, r.id);
      const disabled = q.get("SELECT COUNT(*) n FROM qr_codes WHERE kind = ? AND ref_id = ? AND status = 'disabled'", kind, r.id).n;
      return { ...r, kind, kind_ar: KIND_AR[kind], product_ar: PRODUCTS[r.product] || r.product, qr: c ? { id: c.id, token: c.token, issued_at: c.issued_at, prints: c.prints, last_printed_at: c.last_printed_at } : null, disabled_count: disabled };
    });
}

export function history(ctx, kind, refId) {
  target(ctx, kind, refId);
  return q.all('SELECT c.*, u.name issued_by_name, d.name disabled_by_name FROM qr_codes c LEFT JOIN users u ON u.id = c.issued_by LEFT JOIN users d ON d.id = c.disabled_by WHERE c.kind = ? AND c.ref_id = ? AND c.company_id = ? ORDER BY c.issued_at DESC', kind, refId, ctx.companyId);
}

/**
 * ما يحدث عند المسح: يحدد الرمز السجل، ثم تُطبق صلاحية الماسح.
 * رمز شركة أخرى أو معطل لا يكشف أي بيانات.
 */
export function resolve(ctx, tok) {
  const c = q.get('SELECT * FROM qr_codes WHERE token = ?', String(tok || ''));
  if (!c || c.company_id !== ctx.companyId) throw new HttpError(404, 'رمز QR غير معروف لدى شركتك');
  if (c.status !== 'active') throw new HttpError(410, 'هذا الرمز معطّل — اطلب من المسؤول الملصق الجديد', { disabled_at: c.disabled_at, reason: c.disable_reason });
  const r = target(ctx, c.kind, c.ref_id);
  const canFuel = ctx.can('fueling.create');
  return {
    kind: c.kind, kind_ar: KIND_AR[c.kind], id: r.id, code: r.code, name: r.name, project_code: r.project_code, site_name: r.site_name, product_ar: PRODUCTS[r.product] || r.product,
    link: c.kind === 'asset' ? `/assets/${r.id}` : `/tanks/${r.id}`,
    can_fuel: canFuel && c.kind === 'asset' && r.status === 'active',
    can_use_as_source: canFuel && c.kind === 'tank',
    fuel_link: c.kind === 'asset' ? `/fuel?qr=${c.token}` : `/fuel?source=tank:${r.id}`,
  };
}

/** يتحقق من رمز معدة عند التزويد ويعيد المعدة */
export function assetFromToken(ctx, tok) {
  const c = q.get("SELECT * FROM qr_codes WHERE token = ? AND kind = 'asset'", String(tok || ''));
  if (!c || c.company_id !== ctx.companyId) throw new HttpError(404, 'رمز QR غير معروف لدى شركتك');
  if (c.status !== 'active') throw new HttpError(422, 'رمز QR معطّل');
  return { qr: c, asset: q.get('SELECT * FROM assets WHERE id = ?', c.ref_id) };
}

/** صفحة ملصقات للطباعة (ملصق لكل سجل): اسم الشركة، النوع، الرمز، والرقم الواضح أسفله */
export async function labelsHtml(ctx, items, origin) {
  const { default: QR } = await import('qrcode');
  const labels = [];
  for (const i of items) {
    const r = target(ctx, i.kind, i.id);
    const c = active(i.kind, i.id) || issue(ctx, i.kind, i.id);
    const svg = await QR.toString(`${origin}/q/${c.token}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    q.run('UPDATE qr_codes SET prints = prints + 1, last_printed_at = ? WHERE id = ?', now(), c.id);
    labels.push({ kind_ar: KIND_AR[i.kind], code: r.code, name: r.name, site: r.site_name || '', svg, token: c.token });
  }
  audit(ctx, 'qr.print', 'company', ctx.companyId, { count: labels.length });
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ملصقات QR — ${esc(ctx.companyName)}</title>
<style>@font-face{font-family:'Readex Pro';font-weight:160 700;src:url(/fonts/readex-pro-arabic-wght-normal.woff2) format('woff2');unicode-range:U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFC}
@font-face{font-family:'Readex Pro';font-weight:160 700;src:url(/fonts/readex-pro-latin-wght-normal.woff2) format('woff2')}
*{box-sizing:border-box}body{font-family:'Readex Pro',Tahoma,sans-serif;margin:0;padding:12px;color:#0b1033}
.bar{display:flex;gap:8px;align-items:center;margin-bottom:12px}.bar button{font:inherit;padding:8px 16px;border-radius:8px;border:0;background:#000098;color:#fff;cursor:pointer}
.grid{display:grid;grid-template-columns:repeat(auto-fill,62mm);gap:6mm}
.lbl{width:62mm;height:82mm;border:1.5px solid #000098;border-radius:3mm;padding:3mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;page-break-inside:avoid;break-inside:avoid}
.co{font-weight:700;font-size:10pt;text-align:center;line-height:1.2}.kind{font-size:9pt;background:#000098;color:#fff;border-radius:99px;padding:1px 10px}
.qr svg{width:44mm;height:44mm;display:block}.num{font-size:15pt;font-weight:800;letter-spacing:.5px;direction:ltr}.nm{font-size:8pt;color:#444;text-align:center}
.foot{font-size:6.5pt;color:#777}@media print{.bar{display:none}body{padding:0}@page{margin:8mm}}</style></head><body>
<div class="bar"><button onclick="print()">طباعة</button><span>${labels.length} ملصق — امسح الرمز بكاميرا الجوال لفتح السجل في فيول آب</span></div>
<div class="grid">${labels.map((l) => `<div class="lbl" data-token="${l.token}"><div class="co">${esc(ctx.companyName)}</div><span class="kind">${l.kind_ar}</span>
<div class="qr">${l.svg}</div><div class="num">${l.kind_ar} ${esc(l.code)}</div><div class="nm">${esc(l.name)}${l.site ? ' · ' + esc(l.site) : ''}</div><div class="foot">فيول آب | FUEL APP</div></div>`).join('')}</div></body></html>`;
}
