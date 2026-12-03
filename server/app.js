import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { q, tx, uid, now, audit, notify, HttpError, ROOT, L, ML } from './db.js';
import { authMiddleware, requireAuth, requireCap, verifyPassword, createSession, ROLE_LABELS, ROLE_CAPS, projectScope } from './auth.js';

import core from './routes/core.js';
import site from './routes/site.js';
import transport from './routes/transport.js';
import reports from './routes/reports.js';
import carrier from './routes/carrier.js';
import admin from './routes/admin.js';
import operations from './routes/operations.js';
import accounts from './routes/accounts.js';
import fleet from './routes/fleet.js';
import purchase from './routes/purchase.js';
import distribution from './routes/distribution.js';
import assettools from './routes/assettools.js';
import support from './routes/support.js';
import activity from './routes/activity.js';
import assist from './routes/assist.js';
import tracking from './routes/tracking.js';
import ops from './routes/ops.js';
import cx from './routes/cx.js';
import { track } from './services/activity.js';
import { guard as supportGuard } from './services/support.js';
import { SETUP_ALLOWED, flag } from './services/security.js';
import { captureError } from './services/opsboard.js';
import hub from './routes/hub.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // عنوان IP الحقيقي: قفزة واحدة (موازن Render يضيف عنوان العميل في آخر X-Forwarded-For)؛ القيم السابقة يرسلها العميل ولا يُوثق بها
  // FUELAPP_TRUST_PROXY يغيّر عدد القفزات إن أُضيف وكيل آخر أمام Render (مثل CDN)
  const hops = Number.parseInt(process.env.FUELAPP_TRUST_PROXY ?? '1', 10);
  app.set('trust proxy', Number.isInteger(hops) && hops >= 0 ? hops : 1);
  app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { if (req.url.startsWith('/api/tracking/ingest/') || req.url.startsWith('/api/webhooks/')) req.rawBody = buf; } }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
    // منع تأطير الصفحات من نطاقات أخرى (clickjacking)
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    if (process.env.FUELAPP_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use('/api', authMiddleware);
  // جلسة تحتاج تفعيل التحقق بخطوتين: لا يُسمح إلا بصفحة التفعيل
  app.use('/api', (req, _res, next) => (req.ctx?.restricted === '2fa_setup' && !SETUP_ALLOWED.test(req.path) ? next(new HttpError(403, 'فعّل التحقق بخطوتين أولًا لمتابعة استخدام المنصة', { code: '2fa_setup' })) : next()));
  app.use('/api', (req, _res, next) => (flag('maintenance.read_only', false) && req.method !== 'GET' && req.ctx && !req.ctx.can?.('platform.admin') && !/^\/(auth|security|demo|public|tracking\/ingest|webhooks)/.test(req.path) ? next(new HttpError(503, flag('maintenance.message', 'المنصة في وضع الصيانة مؤقتًا — العرض متاح والتعديل موقوف'))) : next()));
  app.use('/api', supportGuard); // جلسة دعم الأدمن: مشاهدة فقط ومقيدة بالشركة، تُفرض على الخادم
  app.use('/api', track); // سجل نشاط المستخدم: كل إجراء يغيّر بيانات مرتبط بجلسته
  const api = express.Router();
  app.use('/api', api);

  // المسارات مقسمة حسب المجال: الحساب، الموقع والمعدات، النقل، التقارير، الناقل، الإدارة
  for (const register of [core, support, activity, assist, tracking, ops, cx, hub, assettools, site, transport, reports, carrier, fleet, purchase, distribution, operations, accounts, admin]) register(api);

  /* ---------------- معالجة الأخطاء ---------------- */
  api.use((_req, _res, next) => next(new HttpError(404, 'المسار غير موجود')));
  app.use((err, req, res, _next) => {
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : String(err.code || '').startsWith('LIMIT_') ? 400 : 500);
    if (err.code === 'LIMIT_FILE_SIZE') err.message = 'حجم الملف أكبر من المسموح';
    const intended = err instanceof HttpError; // رسائلنا المقصودة (مثل الصيانة 503) تظهر كما هي
    if (status >= 500 && !intended) { console.error(err); captureError(req, err, status); }
    res.status(status).json({ error: status >= 500 && !intended ? 'خطأ داخلي في الخادم' : err.message, details: err.details });
  });

  /* ---------------- الخط الرسمي للصفحات المطبوعة (نفس ملف واجهة المنصة) ---------------- */
  app.use('/fonts', express.static(path.join(ROOT, 'node_modules', '@fontsource-variable', 'readex-pro', 'files'), { maxAge: '30d', fallthrough: false }));

  /* ---------------- واجهة الويب ---------------- */
  const dist = path.join(ROOT, 'web', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h', redirect: false }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  return app;
}
