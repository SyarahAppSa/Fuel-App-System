// طوابير العمل اليدوي لفريق فيول آب: كل بند بمهلة (SLA)، استلام البند باسم الموظف، ومؤشرات أداء لكل موظف
import { q, now, audit, HttpError } from '../db.js';
import { flag, setFlag } from './security.js';

const DEF_SLA = { company_review: 24, company_doc: 24, aramco_auth: 8, topup: 4, ticket: 8 };
export const slas = () => ({ ...DEF_SLA, ...flag('queues.sla_hours', {}) });
export const KINDS = {
  company_review: { label: 'اعتماد شركات جديدة', link: () => '/admin/approvals' },
  company_doc: { label: 'مراجعة وثائق الشركات', link: () => '/admin/approvals' },
  aramco_auth: { label: 'تفويضات الحجز لدى أرامكو', link: () => '/admin/payments' },
  topup: { label: 'مطابقة شحن المحافظ', link: () => '/admin/payments' },
  ticket: { label: 'تذاكر الدعم بلا رد', link: (id) => `/admin/support-inbox?ticket=${id}` },
};
function pending() {
  return {
    company_review: q.all("SELECT id, name_ar title, type sub, created_at FROM companies WHERE status = 'pending' AND type IN ('client','carrier')").map((x) => ({ ...x, sub: x.sub === 'client' ? 'شركة عميلة' : 'ناقل' })),
    company_doc: q.all("SELECT d.id, c.name_ar || ' — ' || d.doc_type title, d.number sub, COALESCE((SELECT created_at FROM companies WHERE id = d.company_id), '') created_at FROM company_documents d JOIN companies c ON c.id = d.company_id WHERE d.status = 'pending'"),
    aramco_auth: q.all("SELECT a.id, c.name_ar title, 'عميل أرامكو ' || a.aramco_customer_no sub, a.created_at FROM aramco_authorizations a JOIN companies c ON c.id = a.company_id WHERE a.status = 'pending'"),
    topup: q.all("SELECT t.id, c.name_ar || ' — ' || t.number title, printf('%.2f ر.س', t.amount_halalas / 100.0) sub, t.created_at FROM wallet_topups t JOIN companies c ON c.id = t.company_id WHERE t.status = 'pending'"),
    ticket: q.all("SELECT t.id, t.no || ' — ' || t.subject title, c.name_ar sub, t.created_at, t.priority FROM support_tickets t JOIN companies c ON c.id = t.company_id WHERE t.status IN ('new','in_progress') AND t.first_response_at IS NULL"),
  };
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** البنود المنجزة مع من أنجزها ووقت الإنجاز — لقياس الأداء */
function done(sinceIso) {
  return [
    ...q.all('SELECT d.reviewed_by user_id, c.created_at start, d.reviewed_at at FROM company_documents d JOIN companies c ON c.id = d.company_id WHERE d.reviewed_at > ? AND d.reviewed_by IS NOT NULL', sinceIso).map((x) => ({ ...x, kind: 'company_doc' })),
    ...q.all('SELECT reviewed_by user_id, created_at start, reviewed_at at FROM aramco_authorizations WHERE reviewed_at > ? AND reviewed_by IS NOT NULL', sinceIso).map((x) => ({ ...x, kind: 'aramco_auth' })),
    ...q.all('SELECT decided_by user_id, created_at start, decided_at at FROM wallet_topups WHERE decided_at > ? AND decided_by IS NOT NULL', sinceIso).map((x) => ({ ...x, kind: 'topup' })),
    ...q.all("SELECT COALESCE(t.assigned_to, (SELECT m.author_id FROM chat_messages m WHERE m.thread_id = t.thread_id AND m.sender = 'agent' ORDER BY m.id LIMIT 1)) user_id, t.created_at start, t.first_response_at at FROM support_tickets t WHERE t.first_response_at > ?", sinceIso).map((x) => ({ ...x, kind: 'ticket' })),
    ...q.all("SELECT a.user_id, c.created_at start, a.at FROM audit_log a JOIN companies c ON c.id = a.entity_id WHERE a.entity = 'company' AND a.action LIKE '%approve%' AND a.at > ?", sinceIso).map((x) => ({ ...x, kind: 'company_review' })),
  ].filter((x) => x.user_id);
}
export function board(ctx, f = {}) {
  if (!ctx.can('platform.view') && !ctx.can('platform.support')) throw new HttpError(403, 'غير مصرح');
  const sla = slas(); const p = pending(); const claims = q.all('SELECT c.*, u.name FROM queue_claims c JOIN users u ON u.id = c.user_id');
  const items = Object.entries(p).flatMap(([kind, rows]) => rows.map((r) => {
    const age = (Date.now() - new Date(r.created_at || Date.now())) / 36e5; const cl = claims.find((c) => c.kind === kind && c.ref_id === r.id);
    return { kind, kind_ar: KINDS[kind].label, id: r.id, title: r.title, sub: r.sub, created_at: r.created_at, age_h: Math.round(age * 10) / 10, sla_h: sla[kind], overdue: age > sla[kind], due_in_h: Math.round((sla[kind] - age) * 10) / 10, claimed_by: cl?.name || null, claimed_mine: cl?.user_id === ctx.userId, link: KINDS[kind].link(r.id), priority: r.priority || null };
  })).filter((x) => (!f.kind || x.kind === f.kind) && (!f.mine || x.claimed_mine) && (!f.overdue || x.overdue)).sort((a, b) => (b.overdue - a.overdue) || (a.due_in_h - b.due_in_h));
  const days = Number(f.days) || 7; const since = new Date(Date.now() - days * 864e5).toISOString();
  const dn = done(since); const staff = {};
  for (const d of dn) { const s = (staff[d.user_id] ||= { user_id: d.user_id, name: q.get('SELECT name FROM users WHERE id = ?', d.user_id)?.name || '—', done: 0, late: 0, hours: [] }); s.done++; const h = (new Date(d.at) - new Date(d.start)) / 36e5; s.hours.push(h); if (h > sla[d.kind]) s.late++; }
  const summary = Object.keys(KINDS).map((k) => { const all = items.filter((x) => x.kind === k); const ds = dn.filter((d) => d.kind === k).map((d) => (new Date(d.at) - new Date(d.start)) / 36e5); return { kind: k, label: KINDS[k].label, open: (p[k] || []).length, overdue: all.filter((x) => x.overdue).length, sla_h: sla[k], median_h: ds.length ? Math.round(median(ds) * 10) / 10 : null, done: ds.length }; });
  return { items, summary, staff: Object.values(staff).map((s) => ({ ...s, avg_h: Math.round(s.hours.reduce((a, b) => a + b, 0) / s.hours.length * 10) / 10, median_h: Math.round(median(s.hours) * 10) / 10, hours: undefined })).sort((a, b) => b.done - a.done), days, sla, can_edit: ctx.can('platform.admin') };
}
export function claim(ctx, kind, refId, release) {
  if (!KINDS[kind]) throw new HttpError(404, 'نوع غير معروف');
  if (release) { q.run('DELETE FROM queue_claims WHERE kind = ? AND ref_id = ? AND (user_id = ? OR ?)', kind, refId, ctx.userId, ctx.can('platform.admin') ? 1 : 0); return { ok: true }; }
  const ex = q.get('SELECT c.*, u.name FROM queue_claims c JOIN users u ON u.id = c.user_id WHERE kind = ? AND ref_id = ?', kind, refId);
  if (ex && ex.user_id !== ctx.userId) throw new HttpError(409, `البند مع ${ex.name}`);
  q.run('INSERT OR REPLACE INTO queue_claims(kind,ref_id,user_id,claimed_at) VALUES (?,?,?,?)', kind, refId, ctx.userId, now());
  audit(ctx, 'queue.claim', kind, refId); return { ok: true };
}
export function saveSla(ctx, b) {
  if (!ctx.can('platform.admin')) throw new HttpError(403, 'لمدير فيول آب');
  const v = {}; for (const k of Object.keys(KINDS)) if (b[k] != null) { const h = Number(b[k]); if (!(h > 0 && h <= 720)) throw new HttpError(400, 'مهلة غير صالحة'); v[k] = h; }
  setFlag(ctx, 'queues.sla_hours', { ...flag('queues.sla_hours', {}), ...v }); return { ok: true, sla: slas() };
}
