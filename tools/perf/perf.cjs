// اختبار أداء منصة هجوم عبر بوابة .NET (البيانات تجريبية)
const ExcelJS = require(require('path').join(__dirname, '../../node_modules/exceljs'));
const B = process.argv[2] || 'http://127.0.0.1:5080';
const out = [];
const log = (k, v) => { out.push([k, v]); console.log(k, JSON.stringify(v)); };
async function tok(email) { const r = await fetch(B + '/api/demo/enter', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); return (await r.json()).token; }
const H = (t, extra = {}) => ({ Authorization: 'Bearer ' + t, ...extra });
async function timed(fn) { const t0 = performance.now(); const r = await fn(); return [r, Math.round(performance.now() - t0)]; }
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const fs = require('fs');
const nodePid = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).find((d) => { try { return fs.readFileSync('/proc/' + d + '/environ', 'utf8').includes(process.env.PERF_DB_MATCH || 'fuelapp.db') && fs.readFileSync('/proc/' + d + '/cmdline', 'utf8').includes('server/index.js'); } catch { return false; } });
const st = (k) => !nodePid ? null : Math.round(Number(fs.readFileSync('/proc/' + nodePid + '/status', 'utf8').match(new RegExp(k + ':\\s+(\\d+)'))[1]) / 1024);
const mem = async () => st('VmRSS');
const memHwm = () => st('VmHWM');

(async () => {
  const t = await tok('client1@fuelapp.demo');
  // ١) استيراد 500 أصل
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('الأصول');
  ws.addRow(['رقم الأصل', 'اسم الأصل', 'النوع', 'الفرع', 'المشروع أو الموقع', 'الرقم التسلسلي']);
  const run = Date.now().toString(36).toUpperCase();
  for (let i = 1; i <= 500; i++) ws.addRow([`PF-${run}-${i}`, `لابتوب ${i}`, 'لابتوب', '', '', `SN-${run}-${i}`]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const form = () => { const f = new FormData(); f.append('file', new Blob([buf]), 'assets-500.xlsx'); return f; };
  const rss0 = await mem();
  const [chk, tChk] = await timed(async () => (await fetch(B + '/api/cx/import/assets/check', { method: 'POST', headers: H(t), body: form() })).json());
  log('import_check_500', { ms: tChk, ok: chk.summary?.ok ?? chk.summary, file_kb: Math.round(buf.length / 1024) });
  const [com, tCom] = await timed(async () => (await fetch(B + '/api/cx/import/assets/commit', { method: 'POST', headers: H(t), body: form() })).json());
  log('import_commit_500', { ms: tCom, created: com.created ?? com.inserted ?? Object.keys(com) });
  // 501 يُرفض
  ws.addRow([`PF-${run}-501`, 'لابتوب 501', 'لابتوب', '', '', `SN-${run}-501`]);
  const b501 = Buffer.from(await wb.xlsx.writeBuffer()); const f501 = new FormData(); f501.append('file', new Blob([b501]), 'a.xlsx');
  const r501 = await fetch(B + '/api/cx/import/assets/check', { method: 'POST', headers: H(t), body: f501 });
  log('import_501_rejected', { status: r501.status });
  // ٢) QR لكل أصل + ملصقات PDF
  const assets = await (await fetch(B + '/api/cx/assets?limit=1000&q=PF-' + run, { headers: H(t) })).json();
  const list = (assets.rows || assets.assets || assets).filter?.((a) => String(a.code).startsWith('PF-' + run)) || [];
  log('assets_with_qr', { count: list.length, with_qr: list.filter((a) => a.qr_token).length });
  const ids = list.map((a) => a.id).join(',');
  const [pdf, tPdf] = await timed(async () => { const r = await fetch(B + '/api/cx/labels.pdf?kind=asset&ids=' + ids, { headers: H(t) }); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength }; });
  log('labels_pdf_500', { ms: tPdf, ...pdf, kb: Math.round(pdf.bytes / 1024) });
  if (list[0]?.qr_token) { const [sc, tSc] = await timed(async () => (await fetch(B + '/api/cx/scan/' + list[0].qr_token, { headers: H(t) })).status); log('qr_scan', { ms: tSc, status: sc }); }
  log('node_rss_mb_before_after_import', { before: rss0, after: await mem() });
  // ٣) تصدير تقارير كبيرة
  for (const path of ['/api/reports/fuelings.xlsx', '/api/reports/fuelings.csv']) {
    const [r, ms] = await timed(async () => { const r = await fetch(B + path, { headers: H(t) }); return { status: r.status, kb: Math.round((await r.arrayBuffer()).byteLength / 1024) }; });
    log('export ' + path, { ms, ...r });
  }
  // ٤) عمل متزامن لعدة شركات (60 ثانية، 30 مستخدمًا افتراضيًا)
  const accounts = ['client1@fuelapp.demo', 'client2@fuelapp.demo', 'finance1@fuelapp.demo', 'carrier1@fuelapp.demo', 'dispatch1@fuelapp.demo', 'pm1@fuelapp.demo'];
  const toks = {}; for (const a of accounts) toks[a] = await tok(a);
  const clientPaths = ['/api/wallet', '/api/trips', '/api/cx/assets', '/api/dashboard', '/api/me', '/api/notifications'];
  const carrierPaths = ['/api/me', '/api/trips', '/api/carrier/overview', '/api/carrier/fleet', '/api/notifications'];
  const lat = {}, errs = {}; let n = 0; const end = Date.now() + 60_000;
  const vu = async (i) => {
    const a = accounts[i % accounts.length]; const paths = a.startsWith('carrier') || a.startsWith('dispatch') ? carrierPaths : clientPaths;
    while (Date.now() < end) {
      const p = paths[Math.floor(Math.random() * paths.length)];
      let s = 0; const [, ms] = await timed(async () => { try { const r = await fetch(B + p, { headers: H(toks[a]) }); s = r.status; await r.arrayBuffer(); } catch { s = 0; } });
      (lat[p] ||= []).push(ms); if (s >= 500 || s === 0) errs[p] = (errs[p] || 0) + 1; n++;
      if (Math.random() < 0.05 && p === '/api/wallet' && !a.startsWith('carrier')) {
        const r = await fetch(B + '/api/wallet/allocate', { method: 'POST', headers: H(toks[a], { 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() }), body: JSON.stringify({ branch_id: '__none__', amount_sar: 1 }) }); await r.arrayBuffer();
      }
    }
  };
  await Promise.all(Array.from({ length: 30 }, (_, i) => vu(i)));
  log('concurrent_60s', { requests: n, rps: Math.round(n / 60), errors_5xx: errs });
  for (const [p, a] of Object.entries(lat)) log('latency ' + p, { n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), max: Math.max(...a) });
  log('node_rss_mb_end', { rss: await mem(), peak: memHwm() });
  require('fs').writeFileSync(process.argv[3] || '/dev/null', JSON.stringify(out, null, 1));
})();
