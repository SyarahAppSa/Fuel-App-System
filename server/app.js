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

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true); // عنوان IP الحقيقي خلف موازن Render
  app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { if (req.url.startsWith('/api/tracking/ingest/')) req.rawBody = buf; } }));
  app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); next(); });
  app.use('/api', authMiddleware);
  app.use('/api', supportGuard); // جلسة دعم الأدمن: مشاهدة فقط ومقيدة بالشركة، تُفرض على الخادم
  app.use('/api', track); // سجل نشاط المستخدم: كل إجراء يغيّر بيانات مرتبط بجلسته
  const api = express.Router();
  app.use('/api', api);

  // المسارات مقسمة حسب المجال: الحساب، الموقع والمعدات، النقل، التقارير، الناقل، الإدارة
  for (const register of [core, support, activity, assist, tracking, ops, cx, assettools, site, transport, reports, carrier, fleet, purchase, distribution, operations, accounts, admin]) register(api);

  /* ---------------- معالجة الأخطاء ---------------- */
  api.use((_req, _res, next) => next(new HttpError(404, 'المسار غير موجود')));
  app.use((err, req, res, _next) => {
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'خطأ داخلي في الخادم' : err.message, details: err.details });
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
