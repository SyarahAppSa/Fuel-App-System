import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { requireAuth } from '../auth.js';
import { HttpError, UPLOAD_DIR } from '../db.js';
import * as As from '../services/assistant.js';
import { sniffUpload } from '../services/documents.js';
import { h, upload } from './_http.js';

/** حفظ مرفق المحادثة (صور وPDF فقط) */
function saveFile(file) {
  if (!file) return null;
  // النوع من محتوى الملف (التوقيع) والامتداد مشتق منه — لا من نوع العميل أو اسم الملف
  const t = sniffUpload(file.buffer);
  if (!t) throw new HttpError(400, 'المرفقات المسموحة: صور أو PDF');
  const dir = path.join(UPLOAD_DIR, 'chat'); fs.mkdirSync(dir, { recursive: true });
  const name = crypto.randomBytes(12).toString('hex') + t.ext;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return { attachment_name: Buffer.from(file.originalname || 'مرفق', 'latin1').toString('utf8').slice(0, 120), attachment_path: 'chat/' + name, attachment_type: t.mime };
}

/** «مساعد هجوم» للعميل والناقل + صندوق «محادثات وتذاكر الدعم» في الأدمن */
export default function register(api) {
  // العميل / الناقل
  api.get('/assist/threads', requireAuth, h((req) => As.threads(req.ctx)));
  api.post('/assist/threads', requireAuth, h((req) => As.startThread(req.ctx, req.body || {})));
  api.get('/assist/threads/:id', requireAuth, h((req) => As.thread(req.ctx, req.params.id)));
  api.post('/assist/threads/:id/messages', requireAuth, upload.single('file'), h((req) => As.post(req.ctx, req.params.id, req.body || {}, saveFile(req.file))));
  api.get('/assist/unread', requireAuth, h((req) => ({ n: As.unread(req.ctx) })));
  api.get('/assist/imports/:id/errors.xlsx', requireAuth, h(async (req, res) => {
    const { name, buf } = await As.importErrorsFile(req.ctx, req.params.id);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="fuelapp.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`); res.end(buf);
  }));
  api.get('/assist/attachments/:id', requireAuth, h((req, res) => {
    const m = As.attachment(req.ctx, req.params.id);
    res.setHeader('Content-Type', m.attachment_type); res.setHeader('Content-Disposition', `inline; filename="fuelapp"; filename*=UTF-8''${encodeURIComponent(m.attachment_name)}`);
    res.setHeader('Cache-Control', 'private, no-store'); res.sendFile(path.join(UPLOAD_DIR, m.attachment_path), { cacheControl: false });
  }));
  // صندوق الدعم (الأدمن وموظفو الدعم)
  api.get('/admin/tickets', requireAuth, h((req) => As.tickets(req.ctx, req.query)));
  api.get('/admin/tickets/agents', requireAuth, h((req) => { As.tickets(req.ctx, { status: 'x' }); return As.agents(); }));
  api.get('/admin/tickets/:id', requireAuth, h((req) => As.ticket(req.ctx, req.params.id)));
  api.post('/admin/tickets/:id/reply', requireAuth, upload.single('file'), h((req) => As.reply(req.ctx, req.params.id, req.body || {}, saveFile(req.file))));
  api.post('/admin/tickets/:id/update', requireAuth, h((req) => As.setTicket(req.ctx, req.params.id, req.body || {})));
}
