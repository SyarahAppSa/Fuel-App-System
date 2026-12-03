import { requireAuth } from '../auth.js';
import { HttpError } from '../db.js';
import * as Act from '../services/activity.js';
import { h, sendXlsx } from './_http.js';

/** «سجل دخول المستخدمين»: الجلسات، محاولات الدخول، ونشاط المستخدم — لمدير الشركة الرئيسي وللأدمن */
export default function register(api) {
  api.get('/activity/options', requireAuth, h((req) => Act.options(req.ctx)));
  api.get('/activity/sessions', requireAuth, h((req) => Act.sessions(req.ctx, req.query)));
  api.get('/activity/sessions/:id', requireAuth, h((req) => Act.session(req.ctx, req.params.id)));
  api.get('/activity/actions', requireAuth, h((req) => Act.actions(req.ctx, req.query).slice(0, 1000)));
  api.get('/activity/attempts', requireAuth, h((req) => Act.attempts(req.ctx, req.query)));
  api.get('/activity/export.xlsx', requireAuth, h(async (req, res) => {
    const sc = Act.scopeOf(req.ctx);
    if (sc.admin && !req.ctx.can('platform.export')) throw new HttpError(403, 'التصدير يحتاج صلاحية التصدير');
    const f = req.query;
    const ss = Act.sessions(req.ctx, { ...f, all: 1 }); const acts = Act.actions(req.ctx, f); const at = Act.attempts(req.ctx, f);
    const items = acts.filter((a) => a.items?.length).flatMap((a) => a.items.map((i) => ({ at: a.at, session_no: a.session_no, who_ar: a.who_ar, action: a.action, ref: i.ref,
      change: i.changes ? i.changes.map((c) => `${c.field}: ${c.from ?? '—'} ← ${c.to ?? '—'}`).join('، ') : [i.before && `قبل: ${Object.entries(i.before).map(([k, v]) => `${k} ${v ?? '—'}`).join('، ')}`, i.after && `بعد: ${Object.entries(i.after).filter(([k]) => !k.startsWith('_')).map(([k, v]) => `${k} ${v ?? '—'}`).join('، ')}`].filter(Boolean).join(' | ') })));
    const fl = Object.entries(f).filter(([k, v]) => v && k !== 'token').map(([k, v]) => `${k}: ${v}`).join(' · ') || 'بدون';
    const note = `${sc.admin ? 'كل الشركات' : req.ctx.companyName} | الفلاتر: ${fl} | أُعدّ: ${new Date().toLocaleString('ar-SA-u-nu-latn-ca-gregory', { timeZone: 'Asia/Riyadh' })}`;
    return sendXlsx(res, 'سجل-دخول-المستخدمين', [
      { name: 'الجلسات', title: 'سجل دخول المستخدمين — الجلسات', note, rows: ss,
        columns: [['no', 'رقم الجلسة'], ['who_ar', 'المستخدم'], ['user_email', 'البريد'], ['role_ar', 'الدور'], ['company_name', 'الشركة'], ['branch_name', 'الفرع'], ['kind_ar', 'طريقة الدخول'], ['support_reason', 'سبب دخول الدعم'],
          ['started_at', 'تسجيل الدخول', 'dt'], ['ended_at', 'الخروج/الانتهاء', 'dt'], ['last_seen_at', 'آخر نشاط', 'dt'], ['status_ar', 'الحالة'], ['ip', 'IP'], ['device', 'الجهاز'], ['os', 'نظام التشغيل'], ['browser', 'المتصفح'], ['actions', 'عدد الإجراءات']] },
      { name: 'نشاط المستخدمين', title: 'نشاط المستخدمين داخل الحساب', note, rows: acts.map((a) => ({ ...a, changes_text: a.changes.map((c) => `${c.field}: ${c.from ?? '—'} ← ${c.to ?? '—'}`).join('، ') })),
        columns: [['at', 'التاريخ والوقت', 'dt'], ['session_no', 'رقم الجلسة'], ['who_ar', 'المنفّذ'], ['role_ar', 'الدور'], ['company_name', 'الشركة'], ['branch_name', 'الفرع'], ['category_ar', 'نوع الإجراء'], ['action', 'الإجراء'], ['ref', 'السجل المتأثر'],
          ['changes_text', 'قبل ← بعد'], ['items_count', 'سجلات Excel'], ['summary', 'الوصف'], ['support_reason', 'سبب دخول الدعم']] },
      { name: 'تفاصيل رفع Excel', columns: [['at', 'الوقت', 'dt'], ['session_no', 'الجلسة'], ['who_ar', 'المنفّذ'], ['action', 'العملية'], ['ref', 'السجل'], ['change', 'التغيير']], rows: items },
      { name: 'محاولات الدخول', columns: [['at', 'الوقت', 'dt'], ['email', 'البريد/الجوال'], ['user_name', 'المستخدم'], ['company_name', 'الشركة'], ['method_ar', 'الطريقة'], ['result_ar', 'النتيجة'], ['reason', 'السبب'], ['ip', 'IP'], ['device', 'الجهاز'], ['os', 'النظام'], ['browser', 'المتصفح'], ['session_no', 'الجلسة']], rows: at },
    ]);
  }));
}
