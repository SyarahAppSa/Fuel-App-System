import multer from 'multer';
import { HttpError, L } from '../db.js';
import { PRODUCTS } from '../services/documents.js';
import { requireAuth, requireCap } from '../auth.js';

/** أدوات HTTP مشتركة لكل وحدات المسارات */
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
export const h = (fn) => (req, res, next) => { try { const r = fn(req, res); if (r instanceof Promise) r.then((v) => v !== undefined && !res.headersSent && res.json(v)).catch(next); else if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { next(e); } };
export const client = (req, _res, next) => (req.ctx?.companyType === 'client' ? next() : next(new HttpError(403, 'هذه الشاشة للشركات العميلة')));
/** حراس الأدوار */
export const C = [requireAuth, client];
export const CK = [requireAuth, (req, _r, n) => (['client', 'carrier'].includes(req.ctx.companyType) && req.ctx.role !== 'driver' ? n() : n(new HttpError(403, 'غير مصرح')))];
export const K = [requireAuth, (req, _r, n) => (req.ctx.companyType === 'carrier' && req.ctx.role !== 'driver' ? n() : n(new HttpError(403, 'هذه الشاشة للناقلين')))];
export const D = [requireAuth, requireCap('driver.execute')];
export const V = [requireAuth, requireCap('platform.view')];
export const XP = [requireAuth, requireCap('platform.export')];
export const A = V;

/** خلية تصدير: لتر من ملّي، ريال من هللة، تاريخ بتوقيت الرياض */
export const cell = (v, t) => (v == null || v === '' ? '' : t === 'l' ? L(v) : t === 'sar' ? v / 100 : t === 'dt' ? new Date(v).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'short' }) : t === 'prod' ? (PRODUCTS[v] || v) : v);

/** تصدير Excel فعلي من اليمين لليسار */
export async function sendXlsx(res, name, sheets) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'فيول آب';
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: sh.note ? 3 : 1 }] });
    if (sh.note) { ws.addRow([sh.title]).font = { bold: true, size: 13 }; ws.addRow([sh.note]); }
    const hr = ws.addRow(sh.columns.map((c) => c[1]));
    hr.font = { bold: true, color: { argb: 'FFFFFFFF' } }; hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000098' } }; });
    for (const r of sh.rows) ws.addRow(sh.columns.map((c) => cell(r[c[0]], c[2])));
    if (sh.totals) { const tr = ws.addRow(sh.columns.map((c, i) => (i === 0 ? 'الإجمالي' : c[0] in sh.totals ? cell(sh.totals[c[0]], c[2]) : ''))); tr.font = { bold: true }; tr.eachCell((x) => { x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EAF8' } }; }); }
    sh.columns.forEach((c, i) => { const col = ws.getColumn(i + 1); col.width = Math.max(12, c[1].length + 4); if (c[2] === 'l') col.numFmt = '#,##0.###'; if (c[2] === 'sar') col.numFmt = '#,##0.00'; });
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="fuelapp.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`);
  res.end(Buffer.from(await wb.xlsx.writeBuffer()));
}

/**
 * ورقة تقرير موحدة: السطر الأول عنوان التقرير، والثاني اسم الشركة والفترة والفلاتر المستخدمة،
 * ثم العناوين العربية والصفوف (اللترات والمبالغ أرقام قابلة للجمع) وسطر الإجمالي.
 */
export function reportSheet(ctx, { name, title, filters = {}, columns, rows, totals }) {
  const { from, to, ...rest } = filters;
  const period = from || to ? `${from || 'البداية'} ← ${to || 'اليوم'}` : 'كل الفترات';
  const f = Object.entries(rest).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${v}`).join(' · ');
  return { name, title: `${title} — ${ctx.companyName}`, note: `الشركة: ${ctx.companyName} | الفترة: ${period} | الفلاتر: ${f || 'بدون'} | عدد السجلات: ${rows.length} | أُعدّ: ${new Date().toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh' })}`, columns, rows, totals };
}
