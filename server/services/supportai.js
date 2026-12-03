// مساعد الدعم بالذكاء الاصطناعي: ملخص التذكرة، أولوية مقترحة مع السبب، ورد مقترح يعدّله الموظف قبل الإرسال
import { q, now } from '../db.js';
import * as As from './assistant.js';
import * as AI from './ai.js';

const URGENT = /(عاجل|ضروري|متوقف|واقف|ما وصل|لم يصل|تأخر الصهريج|حادث|تسرب|خطر|خصم مكرر|انخصم مرتين|سحب مرتين|ما اشتغل|لا يعمل|خربان)/;
const MONEY = /(فلوس|مبلغ|استرجاع|استرداد|فاتورة|محفظة|خصم|دفع|تحويل|رصيد)/;
const REPLY = {
  trip: (n, ref) => `هلا ${n}، شكرًا لتواصلك.\nاطلعنا على ${ref || 'الرحلة'} ونتابع الحين مع الناقل والسائق على موقع الصهريج وموعد الوصول.\nبنرجع لك بالتحديث خلال ساعة كحد أقصى، وتقدر تتابع موقع الصهريج مباشرة من صفحة الرحلة.`,
  balance: (n, ref) => `هلا ${n}، شكرًا لتواصلك.\nراجعنا رصيد ${ref || 'المعدة'}: الرصيد يُحسب من آخر تعديل معتمد ناقص التزويدات المسجلة بعده. إذا تشوف فرق، أرسل لنا رقم عملية التزويد وبنطابقها لك.`,
  import: (n) => `هلا ${n}، شكرًا لتواصلك.\nملف الرفع عليه أخطاء في بعض الصفوف؛ نزّل «ملف الأخطاء» من نتيجة الرفع، صحح الصفوف المذكورة فيه وأعد رفعه — الصفوف المسجلة سابقًا تظهر «مكررة» ولا تتكرر.`,
  qr_nfc: (n) => `هلا ${n}، شكرًا لتواصلك.\nإذا الرمز أو الشريحة ما تنقرأ: تأكد إن الملصق نظيف وغير مخدوش، وجرّب المسح من قائمة «مسح ملصق». إذا استمرت المشكلة نصدر لك ملصقًا بديلًا بنفس رقم الأصل.`,
  docs: (n) => `هلا ${n}، شكرًا لتواصلك.\nتقدر تنزّل الفواتير والتقارير من «المالية ← الفواتير الضريبية» أو «التقارير». إذا تحتاج نسخة معدّلة أو تقرير بفترة محددة، اذكرها لنا ونجهّزها لك.`,
  other: (n) => `هلا ${n}، شكرًا لتواصلك مع دعم فيول آب.\nاستلمنا رسالتك ونراجعها الحين، وبنرد عليك بالتفاصيل في أقرب وقت.`,
};
function rules(t) {
  const text = t.messages.filter((m) => m.sender === 'user').map((m) => m.body || '').join(' \n ');
  const first = (t.user_name || '').split(' ').filter((w) => !/^(م\.|د\.|أ\.)$/.test(w))[0] || '';
  const reasons = []; let priority = t.priority;
  if (URGENT.test(text)) { priority = 'urgent'; reasons.push('كلمات تدل على توقف تشغيل أو خلل عاجل'); }
  else if (MONEY.test(text)) { priority = priority === 'urgent' ? 'urgent' : 'high'; reasons.push('موضوع مالي'); }
  if (t.overdue) { reasons.push('تجاوزت مهلة الرد'); if (priority === 'normal' || priority === 'low') priority = 'high'; }
  if (t.ref_label) reasons.push(`مرتبطة بـ ${t.ref_label}`);
  const lastUser = [...t.messages].reverse().find((m) => m.sender === 'user')?.body || t.subject;
  const summary = `${t.company_name} — ${t.category_ar}${t.ref_label ? ` (${t.ref_label})` : ''}: ${String(lastUser).replace(/\s+/g, ' ').slice(0, 220)}`;
  let reply = (REPLY[t.category] || REPLY.other)(first, t.ref_label);
  const art = As.detect ? (() => { try { return As.detect(lastUser); } catch { return null; } })() : null;
  if (art?.article?.link) reply += `\nوهذا شرح مختصر قد يفيدك: ${art.article.title}`;
  return { summary, priority, reasons: reasons.join('، ') || 'لا مؤشرات عاجلة', reply };
}
/** تحليل التذكرة (يُحفظ ويُعاد عند الطلب أو عند وصول رسالة جديدة) */
export async function analyze(ctx, ticketId, { refresh } = {}) {
  const t = As.ticket(ctx, ticketId);
  const cached = q.get('SELECT * FROM ticket_ai WHERE ticket_id = ?', t.id);
  const lastMsg = t.messages[t.messages.length - 1]?.created_at || t.updated_at;
  if (cached && !refresh && cached.updated_at >= lastMsg) return { ...cached, cached: true };
  const convo = t.messages.slice(-12).map((m) => `${m.sender === 'user' ? 'العميل' : m.sender === 'agent' ? 'الدعم' : 'المساعد'}: ${String(m.body || '').slice(0, 600)}`).join('\n');
  const r = await AI.run('support_assist', {
    companyId: t.company_id, json: true, maxTokens: 700,
    system: 'أنت مساعد فريق دعم منصة فيول آب السعودية لنقل الوقود وإدارته للشركات. اكتب بالعربية بلهجة سعودية مهنية مهذبة ومختصرة. لا تعد بما لا يمكن تأكيده، ولا تختلق أرقامًا أو مواعيد. أعد JSON فقط.',
    prompt: `بيانات التذكرة:\nالشركة: ${t.company_name}\nالتصنيف: ${t.category_ar}\nالأولوية الحالية: ${t.priority}\nالسجل المرتبط: ${t.ref_label || '—'}\nعمر التذكرة: ${Math.round((Date.now() - new Date(t.created_at)) / 3600e3)} ساعة\n\nالمحادثة:\n${convo}\n\nأعد JSON بالمفاتيح: summary (سطر أو سطران)، priority (low|normal|high|urgent)، reasons (سبب الأولوية باختصار)، reply (رد مقترح يرسله موظف الدعم للعميل باسمه الأول).`,
  }, () => ({ json: rules(t) }));
  const j = r.json || rules(t);
  const row = { summary: String(j.summary || '').slice(0, 600), suggested_reply: String(j.reply || '').slice(0, 2000), priority: ['low', 'normal', 'high', 'urgent'].includes(j.priority) ? j.priority : t.priority, reasons: String(j.reasons || '').slice(0, 300), engine: r.engine };
  q.run('INSERT INTO ticket_ai(ticket_id,summary,suggested_reply,priority,reasons,engine,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(ticket_id) DO UPDATE SET summary=excluded.summary, suggested_reply=excluded.suggested_reply, priority=excluded.priority, reasons=excluded.reasons, engine=excluded.engine, updated_at=excluded.updated_at',
    t.id, row.summary, row.suggested_reply, row.priority, row.reasons, row.engine, now());
  return { ticket_id: t.id, ...row, note: r.note || null, current_priority: t.priority };
}
/** مؤشرات الدعم: يحتاج رد، عاجلة، متأخرة، متوسط أول رد (30 يوم)، المحلولة هذا الأسبوع */
export function metrics() {
  const since30 = new Date(Date.now() - 30 * 864e5).toISOString(), since7 = new Date(Date.now() - 7 * 864e5).toISOString(), late = new Date(Date.now() - 24 * 3600e3).toISOString();
  const fr = q.all('SELECT created_at, first_response_at FROM support_tickets WHERE first_response_at IS NOT NULL AND created_at > ?', since30);
  return {
    need_reply: q.get("SELECT COUNT(*) n FROM support_tickets WHERE status IN ('new','in_progress')").n,
    urgent: q.get("SELECT COUNT(*) n FROM support_tickets WHERE status IN ('new','in_progress') AND priority IN ('high','urgent')").n,
    late: q.get("SELECT COUNT(*) n FROM support_tickets WHERE status IN ('new','in_progress') AND first_response_at IS NULL AND created_at < ?", late).n,
    avg_first_response_h: fr.length ? Math.round(fr.reduce((a, t) => a + (new Date(t.first_response_at) - new Date(t.created_at)), 0) / fr.length / 36e5 * 10) / 10 : null,
    week_new: q.get('SELECT COUNT(*) n FROM support_tickets WHERE created_at > ?', since7).n,
    week_resolved: q.get('SELECT COUNT(*) n FROM support_tickets WHERE resolved_at > ?', since7).n,
  };
}
