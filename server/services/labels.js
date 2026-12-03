// ملصقات QR بصيغة PDF: ورقة A4 (3 × 7 ملصق 63.5×38.1 مم) أو ملصق مفرد بمقاس الملصق
// النص العربي يُشكَّل بخط Readex Pro (TTF مضمَّن)، ويُرتَّب ثنائي الاتجاه يدويًا (عربي/لاتيني)، والرمز يُرسم متجهًا.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
const REG = path.join(DIR, 'ReadexPro_400Regular.ttf'), BOLD = path.join(DIR, 'ReadexPro_700Bold.ttf');
const MM = 72 / 25.4;
const LABEL = { w: 63.5 * MM, h: 38.1 * MM };
const SHEET = { cols: 3, rows: 7, left: 7.2 * MM, top: 15.1 * MM, pitchX: 66 * MM, pitchY: 38.1 * MM };
const AR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<' };
/** وحدات السطر بالترتيب المنطقي: كل كلمة عربية وحدة مستقلة، والكلمات اللاتينية/الأرقام المتتالية وحدة واحدة */
function units(text) {
  const out = [];
  for (const w of String(text ?? '').trim().split(/\s+/).filter(Boolean)) {
    const rtl = AR.test(w) || (!/[A-Za-z0-9]/.test(w) && (!out.length || out[out.length - 1].rtl));
    const last = out[out.length - 1];
    if (!rtl && last && !last.rtl) last.t += ' ' + w; else out.push({ t: rtl ? [...w].map((c) => MIRROR[c] || c).join('') : w, rtl });
  }
  return out;
}
const lineWidth = (doc, us, size, font) => { doc.font(font).fontSize(size); const sp = doc.widthOfString(' '); return us.reduce((a, u) => a + doc.widthOfString(u.t), 0) + sp * Math.max(0, us.length - 1); };
/** سطر من اليمين لليسار في المنتصف، مع تصغير الخط ثم الاختصار عند الحاجة */
function rtlLine(doc, text, cx, y, maxW, font, size, minSize = 5.5) {
  let s = size, t = String(text ?? '').trim(), us = units(t);
  while (lineWidth(doc, us, s, font) > maxW && s > minSize) s -= 0.25;
  while (lineWidth(doc, us, s, font) > maxW && t.length > 3) { t = t.slice(0, -1).trimEnd(); us = units(t + '…'); }
  const w = lineWidth(doc, us, s, font); doc.font(font).fontSize(s); const sp = doc.widthOfString(' ');
  let x = cx + w / 2; // الوحدة الأولى تبدأ من اليمين
  for (const u of us) { const uw = doc.widthOfString(u.t); x -= uw; doc.text(u.t, x, y, { lineBreak: false, width: uw + 4 }); x -= sp; }
  return s;
}
function drawQr(doc, text, x, y, size) {
  const q = QRCode.create(text, { errorCorrectionLevel: 'M' }); const n = q.modules.size, d = q.modules.data, m = size / n;
  for (let r = 0; r < n; r++) { let c = 0; while (c < n) { if (d[r * n + c]) { let e = c; while (e < n && d[r * n + e]) e++; doc.rect(x + c * m, y + r * m, (e - c) * m + 0.05, m + 0.05); c = e; } else c++; } }
  doc.fill('#000');
}
function drawLabel(doc, L, x, y, company) {
  const { w, h } = LABEL;
  doc.save().roundedRect(x + 1.5, y + 1.5, w - 3, h - 3, 6).lineWidth(0.4).strokeColor('#c8ccd6').stroke().restore();
  doc.fillColor('#000098'); rtlLine(doc, company, x + w / 2, y + 4.5, w - 14, BOLD, 6.2);
  const qs = 23 * MM; drawQr(doc, L.url, x + (w - qs) / 2, y + 13, qs);
  doc.fillColor('#101828'); rtlLine(doc, L.name, x + w / 2, y + 13 + qs + 2.5, w - 10, BOLD, 8.2);
  doc.fillColor('#101828'); rtlLine(doc, L.code + (L.sub ? `  ·  ${L.sub}` : ''), x + w / 2, y + 13 + qs + 12.5, w - 10, REG, 7.4);
}
/** labels: [{ url, name, code, sub }] — single: ملصق واحد بمقاس الملصق */
export function labelsPdf({ company, labels, single, title = 'ملصقات QR' }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument(single ? { size: [LABEL.w, LABEL.h], margin: 0, info: { Title: title } } : { size: 'A4', margin: 0, info: { Title: title } });
    const bufs = []; doc.on('data', (b) => bufs.push(b)); doc.on('end', () => resolve(Buffer.concat(bufs))); doc.on('error', reject);
    labels.forEach((L, i) => {
      if (single) { if (i) doc.addPage({ size: [LABEL.w, LABEL.h], margin: 0 }); drawLabel(doc, L, 0, 0, company); return; }
      const per = SHEET.cols * SHEET.rows, k = i % per; if (i && !k) doc.addPage({ size: 'A4', margin: 0 });
      const col = k % SHEET.cols, row = Math.floor(k / SHEET.cols);
      drawLabel(doc, L, SHEET.left + (SHEET.cols - 1 - col) * SHEET.pitchX, SHEET.top + row * SHEET.pitchY, company); // الترتيب من اليمين
    });
    doc.end();
  });
}
