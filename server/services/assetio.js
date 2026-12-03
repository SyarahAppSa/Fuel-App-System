// إضافة المعدات جماعيًا من Excel: نموذج عربي ← معاينة كل صف (جاهز/مكرر/يحتاج تصحيح) ← اعتماد الصحيح فقط
// المكرر (رقم المعدة موجود في الشركة) لا يُضاف ولا يُحدَّث تلقائيًا؛ تحديثه إجراء منفصل باعتماد صريح
import { q, tx, uid, now, audit, HttpError, L, ML } from '../db.js';
import { PRODUCTS } from './documents.js';

const CAT_IN = { 'معدة ثقيلة': 'heavy_equipment', 'معدة': 'heavy_equipment', 'مولد': 'generator', 'مركبة': 'vehicle', 'سيارة': 'vehicle', 'أصل ثابت': 'fixed', heavy_equipment: 'heavy_equipment', generator: 'generator', vehicle: 'vehicle', fixed: 'fixed' };
const CAT_AR = { heavy_equipment: 'معدة ثقيلة', generator: 'مولد', vehicle: 'مركبة', fixed: 'أصل ثابت' };
const FUEL_IN = { 'ديزل': 'diesel', 'بنزين 91': 'gasoline91', 'بنزين91': 'gasoline91', 'بنزين 95': 'gasoline95', 'بنزين95': 'gasoline95', diesel: 'diesel', gasoline91: 'gasoline91', gasoline95: 'gasoline95' };
const METER_IN = { 'ساعات': 'hours', 'ساعات تشغيل': 'hours', 'ساعة': 'hours', 'كم': 'km', 'كيلومتر': 'km', 'بدون': 'none', '': 'none' };
const METER_AR = { hours: 'ساعات', km: 'كم', none: 'بدون' };

// [العنوان في الملف، المفتاح، إلزامي، الشرح]
export const COLS = [
  ['رقم المعدة', 'code', true, 'رقم فريد داخل الشركة، مثل EQ-025'],
  ['اسم المعدة', 'name', true, 'مثل: حفار كاتربيلر 336'],
  ['النوع', 'category', true, 'معدة ثقيلة، مولد، مركبة، أصل ثابت'],
  ['رقم اللوحة أو الرقم التسلسلي', 'plate_or_serial', false, 'لوحة المركبة أو الرقم التسلسلي للمعدة'],
  ['الفرع', 'branch', false, 'اسم الفرع كما في المنصة (للتحقق من المشروع)'],
  ['المشروع', 'project', false, 'رمز المشروع، مثل PRJ-101'],
  ['الموقع', 'site', false, 'اسم الموقع كما في المنصة، ويجب أن يتبع المشروع'],
  ['نوع الوقود', 'fuel_type', true, 'ديزل، بنزين 91، بنزين 95'],
  ['سعة الخزان باللتر', 'tank_capacity', false, 'رقم بين 1 و 20,000'],
  ['نوع العداد', 'meter', false, 'ساعات، كم، بدون (الافتراضي: بدون)'],
];
const header = (c) => (c[2] ? `${c[0]} *` : c[0]);
const norm = (s) => String(s ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
const AR = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();

export async function template(ctx) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'فيول آب';
  const ws = wb.addWorksheet('المعدات', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  const hr = ws.addRow(COLS.map(header)); hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hr.eachCell((c, i) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLS[i - 1][2] ? 'FFC00000' : 'FF000098' } }; });
  const p = q.get('SELECT p.code, s.name site, b.name branch FROM projects p LEFT JOIN branches b ON b.id = p.branch_id LEFT JOIN sites s ON s.project_id = p.id WHERE p.company_id = ? ORDER BY p.code LIMIT 1', ctx.companyId) || {};
  COLS.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(16, c[0].length + 6); });
  const help = wb.addWorksheet('التعليمات', { views: [{ rightToLeft: true }] });
  help.addRow(['العمود', 'إلزامي', 'الشرح']).font = { bold: true };
  for (const c of COLS) help.addRow([c[0], c[2] ? 'نعم (عليه *)' : 'لا', c[3]]);
  help.addRow([]); help.addRow(['• الأعمدة الحمراء وعليها * إلزامية. ابدأ الإدخال من الصف الثاني في ورقة «المعدات» ولا تغيّر عناوين الأعمدة.']);
  help.addRow([]); help.addRow(['مثال لصف صحيح:']).font = { bold: true };
  help.addRow(COLS.map((c) => c[0])).font = { bold: true };
  help.addRow(['EQ-025', 'حفار كاتربيلر 320', 'معدة ثقيلة', 'CAT320-9921', p.branch || '', p.code || '', p.site || '', 'ديزل', 600, 'ساعات']);
  help.addRow(['• رقم المعدة الموجود مسبقًا في الشركة يظهر «مكررًا» ولا يُضاف؛ تحديث بياناته إجراء منفصل في المعاينة.']);
  help.getColumn(1).width = 30; help.getColumn(2).width = 14; help.getColumn(3).width = 70;
  const lists = wb.addWorksheet('القيم المتاحة', { views: [{ rightToLeft: true }] });
  lists.addRow(['الفرع', 'المشروع', 'اسم المشروع', 'الموقع']).font = { bold: true };
  for (const r of q.all('SELECT b.name branch, p.code, p.name, s.name site FROM projects p LEFT JOIN branches b ON b.id = p.branch_id LEFT JOIN sites s ON s.project_id = p.id WHERE p.company_id = ? ORDER BY p.code', ctx.companyId).filter((r) => !ctx.scoped || ctx.inScope(q.get('SELECT id FROM projects WHERE code = ? AND company_id = ?', r.code, ctx.companyId)?.id)))
    lists.addRow([r.branch || '', r.code, r.name, r.site || '']);
  lists.addRow([]); lists.addRow(['النوع', 'نوع الوقود', 'نوع العداد']).font = { bold: true };
  [['معدة ثقيلة', 'ديزل', 'ساعات'], ['مولد', 'بنزين 91', 'كم'], ['مركبة', 'بنزين 95', 'بدون'], ['أصل ثابت', '', '']].forEach((r) => lists.addRow(r));
  [1, 2, 3, 4].forEach((i) => { lists.getColumn(i).width = 24; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** يحوّل صف الملف إلى حقول بالأسماء الداخلية (يتسامح مع * والمسافات) */
function mapRow(r) {
  const byHead = Object.fromEntries(Object.entries(r).filter(([k]) => k !== '__row').map(([k, v]) => [norm(k), v]));
  return Object.fromEntries(COLS.map((c) => [c[1], AR(byHead[c[0]] ?? '')]));
}

export function check(ctx, rawRows) {
  const projects = q.all('SELECT p.id, p.code, p.branch_id, b.name branch_name FROM projects p LEFT JOIN branches b ON b.id = p.branch_id WHERE p.company_id = ?', ctx.companyId);
  const byCode = Object.fromEntries(projects.map((p) => [p.code.toLowerCase(), p]));
  const branches = Object.fromEntries(q.all('SELECT id, name FROM branches WHERE company_id = ?', ctx.companyId).map((b) => [b.name, b]));
  const sites = q.all('SELECT id, name, project_id FROM sites WHERE company_id = ?', ctx.companyId);
  const seen = new Map();
  const rows = rawRows.map((raw, i) => {
    const r = mapRow(raw); const errors = []; const rowNo = raw.__row || i + 2;
    const code = r.code.toUpperCase();
    if (!code) errors.push('رقم المعدة مطلوب');
    else if (seen.has(code)) errors.push(`رقم المعدة مكرر في الملف (الصف ${seen.get(code)})`);
    else seen.set(code, rowNo);
    if (!r.name) errors.push('اسم المعدة مطلوب');
    const category = CAT_IN[r.category]; if (!category) errors.push(r.category ? `نوع غير معروف «${r.category}»` : 'النوع مطلوب');
    const fuel_type = FUEL_IN[r.fuel_type]; if (!fuel_type) errors.push(r.fuel_type ? `نوع وقود غير معروف «${r.fuel_type}»` : 'نوع الوقود مطلوب');
    const meter_type = METER_IN[r.meter] ?? null; if (meter_type == null) errors.push(`نوع عداد غير معروف «${r.meter}»`);
    let cap = null; if (r.tank_capacity) { cap = Number(String(r.tank_capacity).replace(/,/g, '')); if (!(cap > 0 && cap <= 20000)) { errors.push('سعة الخزان رقم بين 1 و 20,000'); cap = null; } }
    let project = null, site = null, branch = null;
    if (r.branch) { branch = branches[r.branch]; if (!branch) errors.push(`الفرع «${r.branch}» غير موجود`); }
    if (r.project) {
      project = byCode[r.project.toLowerCase()]; if (!project) errors.push(`المشروع «${r.project}» غير موجود`);
      else if (branch && project.branch_id !== branch.id) errors.push(`المشروع ${project.code} لا يتبع فرع ${branch.name}`);
    }
    if (r.site) {
      site = sites.find((s) => s.name === r.site); if (!site) errors.push(`الموقع «${r.site}» غير موجود`);
      else if (project && site.project_id !== project.id) errors.push('الموقع لا يتبع المشروع المحدد');
      else if (!project) project = projects.find((p) => p.id === site.project_id) || null;
    }
    if (ctx.scoped && (!project || !ctx.inScope(project.id))) errors.push('المشروع خارج صلاحيتك — حدد مشروعًا من نطاقك');
    const data = { code, name: r.name, category, category_ar: CAT_AR[category] || r.category, plate_or_serial: r.plate_or_serial || null, branch: branch?.name || project?.branch_name || null,
      project_id: project?.id || null, project_code: project?.code || null, site_id: site?.id || null, site_name: site?.name || null, fuel_type, fuel_ar: PRODUCTS[fuel_type] || r.fuel_type, tank_capacity_liters: cap, meter_type: meter_type || 'none' };
    const existing = code && !errors.some((e) => e.includes('مكرر في الملف')) ? q.get('SELECT a.*, p.code project_code, s.name site_name FROM assets a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN sites s ON s.id = a.site_id WHERE a.company_id = ? AND a.code = ?', ctx.companyId, code) : null;
    let changes = null;
    if (existing && !errors.length) {
      if (ctx.scoped && !ctx.inScope(existing.project_id)) errors.push('المعدة الموجودة خارج صلاحيتك');
      changes = [['الاسم', existing.name, data.name], ['النوع', CAT_AR[existing.category], data.category_ar], ['اللوحة / الرقم التسلسلي', existing.plate_or_serial, data.plate_or_serial], ['نوع الوقود', PRODUCTS[existing.fuel_type], data.fuel_ar],
        ['سعة الخزان', existing.tank_capacity_ml == null ? null : L(existing.tank_capacity_ml), data.tank_capacity_liters], ['نوع العداد', METER_AR[existing.meter_type], METER_AR[data.meter_type]],
        ['المشروع', existing.project_code, data.project_code || existing.project_code], ['الموقع', existing.site_name, data.site_name || existing.site_name]]
        .filter(([, a, b]) => String(a ?? '') !== String(b ?? '')).map(([field, from, to]) => ({ field, from, to }));
    }
    return { row: rowNo, raw, data, errors, status: errors.length ? 'error' : existing ? 'duplicate' : 'new', existing_id: existing?.id || null, changes };
  });
  return { rows, summary: { total: rows.length, new: rows.filter((r) => r.status === 'new').length, duplicate: rows.filter((r) => r.status === 'duplicate').length, error: rows.filter((r) => r.status === 'error').length,
    duplicate_with_changes: rows.filter((r) => r.status === 'duplicate' && r.changes?.length).length } };
}

function insert(ctx, d) {
  const id = uid('ast_');
  q.run(`INSERT INTO assets(id,company_id,code,name,category,fuel_type,plate_or_serial,project_id,site_id,status,meter_type,tank_capacity_ml) VALUES (?,?,?,?,?,?,?,?,?,'active',?,?)`,
    id, ctx.companyId, d.code, d.name, d.category, d.fuel_type, d.plate_or_serial, d.project_id, d.site_id, d.meter_type, d.tank_capacity_liters ? ML(d.tank_capacity_liters) : null);
  q.run('INSERT INTO asset_assignments(id,asset_id,project_id,site_id,cost_center_id,effective_from,created_by) VALUES (?,?,?,?,?,?,?)', uid('asg_'), id, d.project_id, d.site_id, null, now(), ctx.userId);
  return id;
}

/** اعتماد الصفوف الجديدة الصحيحة فقط */
export function commitNew(ctx, rawRows) {
  const chk = check(ctx, rawRows);
  return tx(() => {
    const created = chk.rows.filter((r) => r.status === 'new').map((r) => ({ id: insert(ctx, r.data), code: r.data.code }));
    audit(ctx, 'asset.import', 'company', ctx.companyId, { created: created.length, duplicate: chk.summary.duplicate, error: chk.summary.error });
    return { ...chk.summary, created };
  });
}

/** تحديث بيانات المعدات المكررة: إجراء منفصل لأرقام يحددها العميل صراحة */
export function updateDuplicates(ctx, rawRows, codes) {
  const pick = new Set((codes || []).map((c) => String(c).toUpperCase()));
  if (!pick.size) throw new HttpError(400, 'حدد المعدات المراد تحديثها');
  const chk = check(ctx, rawRows);
  return tx(() => {
    const updated = [];
    for (const r of chk.rows.filter((x) => x.status === 'duplicate' && pick.has(x.data.code) && x.changes?.length)) {
      const d = r.data, a = q.get('SELECT * FROM assets WHERE id = ?', r.existing_id);
      q.run('UPDATE assets SET name = ?, category = ?, plate_or_serial = ?, fuel_type = ?, tank_capacity_ml = ?, meter_type = ? WHERE id = ?', d.name, d.category, d.plate_or_serial, d.fuel_type, d.tank_capacity_liters ? ML(d.tank_capacity_liters) : a.tank_capacity_ml, d.meter_type, a.id);
      if ((d.project_id && d.project_id !== a.project_id) || (d.site_id && d.site_id !== a.site_id)) {
        // النقل بين المشاريع بتاريخ نفاذ حتى تبقى التقارير التاريخية صحيحة
        q.run('UPDATE assets SET project_id = ?, site_id = ? WHERE id = ?', d.project_id || a.project_id, d.site_id || a.site_id, a.id);
        q.run('INSERT INTO asset_assignments(id,asset_id,project_id,site_id,cost_center_id,effective_from,created_by) VALUES (?,?,?,?,?,?,?)', uid('asg_'), a.id, d.project_id || a.project_id, d.site_id || a.site_id, a.cost_center_id, now(), ctx.userId);
      }
      audit(ctx, 'asset.import.update', 'asset', a.id, { changes: r.changes });
      updated.push({ id: a.id, code: d.code, changes: r.changes });
    }
    return { updated };
  });
}

/** ملف Excel بالصفوف المرفوضة بنفس أعمدة النموذج مع سبب الرفض، لتصحيحها وإعادة رفعها */
export async function rejectedFile(ctx, rawRows, includeDuplicates) {
  const chk = check(ctx, rawRows);
  const bad = chk.rows.filter((r) => r.status === 'error' || (includeDuplicates && r.status === 'duplicate'));
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'فيول آب';
  const ws = wb.addWorksheet('صفوف للتصحيح', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  const hr = ws.addRow([...COLS.map(header), 'الصف في الملف الأصلي', 'سبب الرفض']); hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000098' } }; });
  for (const r of bad) { const m = mapRow(r.raw); ws.addRow([...COLS.map((c) => (c[1] === 'tank_capacity' && m[c[1]] !== '' && !isNaN(m[c[1]]) ? Number(m[c[1]]) : m[c[1]])), r.row, r.status === 'duplicate' ? 'رقم المعدة موجود مسبقًا في الشركة' : r.errors.join('؛ ')]); }
  COLS.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(16, c[0].length + 6); }); ws.getColumn(COLS.length + 2).width = 60;
  return { buf: Buffer.from(await wb.xlsx.writeBuffer()), count: bad.length };
}
