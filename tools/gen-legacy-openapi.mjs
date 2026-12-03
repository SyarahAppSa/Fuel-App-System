// يولّد مواصفة OpenAPI لمسارات الخادم الحالي (Node) من تعريفات المسارات: الطريقة، المسار، المعاملات، الحراس والصلاحيات.
// الاستخدام: node tools/gen-legacy-openapi.mjs > docs/handover/openapi-legacy.json
import fs from 'node:fs'; import path from 'node:path';
const dir = new URL('../server/routes/', import.meta.url).pathname;
const GUARD = { C: 'شركة عميلة', K: 'ناقل (غير السائق)', CK: 'عميل أو ناقل (غير السائق)', D: 'سائق', V: 'موظف منصة (platform.view)', A: 'موظف منصة (platform.view)', XP: 'تصدير المنصة (platform.export)' };
const TAGS = { accounts: 'المحفظة والحسابات', activity: 'سجل النشاط', admin: 'إدارة المنصة', assettools: 'المعدات وQR', assist: 'المساعد والمحادثات', carrier: 'الناقل', core: 'الحساب والجلسة', cx: 'العُهد والطلبات والعقود', distribution: 'التوزيع', fleet: 'الأسطول والسائقون', hub: 'لوحة الإدارة', operations: 'العمليات', ops: 'العمليات التشغيلية', purchase: 'المشتريات', reports: 'التقارير', site: 'المواقع والمخزون', support: 'الدعم الفني', tracking: 'التتبع', transport: 'النقل والطلبات' };
const net = new Set(['post /api/auth/login', 'post /api/auth/2fa', 'post /api/auth/logout', 'get /api/wallet', 'post /api/wallet/allocate', 'post /api/wallet/withdraw']);
const paths = {}; let n = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js') && !x.startsWith('_')).sort()) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8'); const mod = f.replace('.js', '');
  const re = /api\.(get|post|put|patch|delete)\(\s*'([^']+)'\s*,([^\n]*)/g; let m;
  while ((m = re.exec(src))) {
    const [, method, raw, rest] = m;
    const p = '/api' + raw.replace(/:([A-Za-z_]+)(\([^)]*\))?\??/g, '{$1}');
    const params = [...raw.matchAll(/:([A-Za-z_]+)(\(([^)]*)\))?/g)].map((x) => ({ name: x[1], in: 'path', required: true, schema: x[3] ? { type: 'string', enum: x[3].split('|') } : { type: 'string' } }));
    const guards = [...rest.matchAll(/\.\.\.(C|K|CK|D|V|A|XP)\b/g)].map((x) => GUARD[x[1]]);
    const caps = [...rest.matchAll(/requireCap\(([^)]*)\)/g)].flatMap((x) => x[1].match(/'([^']+)'/g) || []).map((x) => x.slice(1, -1));
    const auth = /requireAuth|\.\.\.(C|K|CK|D|V|A|XP)\b|requireCap/.test(rest);
    const upload = /upload\.(single|array|fields)\('([^']+)'/.exec(rest);
    const op = {
      tags: [TAGS[mod] || mod], operationId: `${method}_${p.replace(/[^A-Za-z0-9]+/g, '_')}`.replace(/_+$/, ''),
      summary: `${method.toUpperCase()} ${p}`,
      description: [guards.length ? 'النطاق: ' + guards.join('، ') : '', caps.length ? 'الصلاحيات (أي منها): ' + caps.join('، ') : '', net.has(`${method} ${p}`) ? 'منقول إلى .NET — انظر openapi-net.json' : 'يعمل من الخادم الحالي'].filter(Boolean).join(' · '),
      parameters: params.length ? params : undefined,
      security: auth ? [{ bearer: [] }] : [],
      'x-source': `server/routes/${f}:${src.slice(0, m.index).split('\n').length}`,
      responses: { 200: { description: 'نجاح (JSON أو ملف)' }, 400: { $ref: '#/components/responses/Error' }, 401: { $ref: '#/components/responses/Error' }, 403: { $ref: '#/components/responses/Error' }, 404: { $ref: '#/components/responses/Error' } },
    };
    if (upload) op.requestBody = { content: { 'multipart/form-data': { schema: { type: 'object', properties: { [upload[2]]: { type: 'string', format: 'binary' } } } } } };
    else if (method !== 'get' && method !== 'delete') op.requestBody = { content: { 'application/json': { schema: { type: 'object' } } } };
    (paths[p] ||= {})[method] = op; n++;
  }
}
console.log(JSON.stringify({
  openapi: '3.1.0',
  info: { title: 'واجهة منصة هجوم — مسارات الخادم الحالي', version: new Date().toISOString().slice(0, 10), description: `مولّدة تلقائيًا من server/routes (${n} مسارًا). المصادقة: Authorization: Bearer <token>. الأخطاء: { error, details }. المبالغ بالهللة والكميات بالملّي لتر. أعد التوليد: node tools/gen-legacy-openapi.mjs` },
  servers: [{ url: 'https://hojoom.ai' }],
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, responses: { Error: { description: 'خطأ برسالة عربية', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' }, details: {} } } } } } } },
  paths,
}, null, 1));
