import multer from 'multer';
import zlib from 'node:zlib';
import { HttpError, L } from '../db.js';
import { PRODUCTS } from '../services/documents.js';
import { requireAuth, requireCap } from '../auth.js';

/** أدوات HTTP مشتركة لكل وحدات المسارات */
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
/** رفع ملفات الاستيراد (Excel/CSV): ملف واحد بحد 5MB */
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: IMPORT_MAX_BYTES, files: 1, fields: 50 } });

/**
 * فحص ملف xlsx قبل تسليمه لـexceljs (حماية من قنبلة فك الضغط): يقرأ الدليل المركزي لملف ZIP من نهايته
 * ويرفض أكثر من 2000 إدخال، أو إدخالًا يتجاوز 25MB بعد فك الضغط، أو مجموعًا يتجاوز 40MB.
 * ولأن الأحجام في الدليل يكتبها صانع الملف، تُفك الإدخالات المضغوطة فعليًا بسقف إخراج لا يتجاوز الحد.
 */
export const ZIP_LIMITS = { entries: 2000, entry: 25 * 1024 * 1024, total: 40 * 1024 * 1024 };
export function assertSafeXlsx(buf, limits = ZIP_LIMITS) {
  const bad = (msg = 'ملف Excel غير صالح — احفظه بصيغة xlsx وأعد رفعه') => new HttpError(400, msg);
  const big = () => new HttpError(413, 'محتوى ملف Excel بعد فك الضغط أكبر من المسموح — قسّم البيانات إلى أكثر من ملف');
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw bad();
  // نهاية الدليل المركزي (EOCD): آخر 22 بايت + تعليق حتى 65535
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw bad();
  const count = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw bad(); // ZIP64 غير مدعوم لملفات الاستيراد
  if (count > limits.entries) throw big();
  if (cdOff + cdSize > eocd) throw bad();
  let p = cdOff, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > eocd || buf.readUInt32LE(p) !== 0x02014b50) throw bad();
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), loc = buf.readUInt32LE(p + 42);
    if (usize > limits.entry || (total += usize) > limits.total) throw big();
    // التحقق الفعلي: فك الإدخال بسقف إخراج (الحجم المعلن قد يكون كاذبًا)
    if (loc + 30 > buf.length || buf.readUInt32LE(loc) !== 0x04034b50) throw bad();
    const start = loc + 30 + buf.readUInt16LE(loc + 26) + buf.readUInt16LE(loc + 28);
    if (start + csize > buf.length) throw bad();
    const cap = Math.min(limits.entry, limits.total - (total - usize));
    if (method === 8) {
      let out;
      try { out = zlib.inflateRawSync(buf.subarray(start, start + csize), { maxOutputLength: cap + 1 }); }
      catch (e) { if (e.code === 'ERR_BUFFER_TOO_LARGE' || e instanceof RangeError) throw big(); throw bad(); }
      if (out.length > cap) throw big();
      total += out.length - usize;
    } else if (method === 0) { if (csize > cap) throw big(); }
    else throw bad();
    p += 46 + nl + xl + cl;
  }
  return { entries: count, total };
}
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
  const wb = new ExcelJS.Workbook(); wb.creator = 'هجوم';
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: sh.note ? 3 : 1 }] });
    if (sh.note) { ws.addRow([sh.title]).font = { bold: true, size: 13 }; ws.addRow([sh.note]); }
    const hr = ws.addRow(sh.columns.map((c) => c[1]));
    hr.font = { bold: true, color: { argb: 'FFFFFFFF' } }; hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1240' } }; });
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
