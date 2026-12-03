// الذكاء الاصطناعي بسقف صرف يومي: استدعاء Claude عند توفر المفتاح والنموذج، وإلا (أو عند بلوغ السقف/الإيقاف) المحرك القاعدي المجاني
// الإعداد من متغيرات البيئة: ANTHROPIC_API_KEY، AI_MODEL، AI_PRICE_IN_PER_MTOK، AI_PRICE_OUT_PER_MTOK (دولار لكل مليون رمز)
import { q, now, HttpError } from '../db.js';
import { flag, setFlag } from './security.js';

const dayStart = () => { const d = new Date(Date.now() + 3 * 3600e3); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() - 3 * 3600e3).toISOString(); };
export const config = () => ({ key: !!process.env.ANTHROPIC_API_KEY, model: process.env.AI_MODEL || null, price_in: Number(process.env.AI_PRICE_IN_PER_MTOK || 0), price_out: Number(process.env.AI_PRICE_OUT_PER_MTOK || 0), daily_cap_usd: Number(flag('ai.daily_cap_usd', 10)), paused: !!flag('ai.paused', false) });
export const spentToday = () => q.get("SELECT COALESCE(SUM(cost_usd),0) s FROM ai_usage WHERE at >= ? AND engine = 'claude'", dayStart()).s;
/** هل يُستخدم Claude الآن؟ مع سبب عدم الاستخدام */
export function available() {
  const c = config();
  if (!c.key || !c.model) return { ok: false, reason: 'لم يُضبط مفتاح الذكاء الاصطناعي أو النموذج — يعمل المحرك القاعدي' };
  if (c.paused) return { ok: false, reason: 'الذكاء الاصطناعي موقوف من لوحة الطوارئ' };
  if (spentToday() >= c.daily_cap_usd) return { ok: false, reason: `بلغ الصرف اليومي السقف (${c.daily_cap_usd}$) — يعمل المحرك القاعدي حتى منتصف الليل` };
  return { ok: true };
}
const log = (feature, companyId, engine, ok, o = {}) => q.run('INSERT INTO ai_usage(feature,company_id,engine,ok,input_tokens,output_tokens,cost_usd,ms,error) VALUES (?,?,?,?,?,?,?,?,?)', feature, companyId || null, engine, ok ? 1 : 0, o.input || null, o.output || null, o.cost || 0, o.ms || null, o.error || null);
/**
 * تشغيل ميزة ذكاء: fallback() دالة قاعدية تُستخدم عند عدم التوفر أو الفشل.
 * يعيد { text, engine, json? }
 */
export async function run(feature, { system, prompt, maxTokens = 600, companyId, json = false }, fallback) {
  const av = available();
  if (!av.ok) { const r = await fallback(); log(feature, companyId, 'rules', true); return { ...r, engine: 'rules', note: av.reason }; }
  const c = config(); const t0 = Date.now();
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: c.model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] }), signal: AbortSignal.timeout(25000) });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const input = data.usage?.input_tokens || 0, output = data.usage?.output_tokens || 0;
    const cost = (input * c.price_in + output * c.price_out) / 1e6;
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    log(feature, companyId, 'claude', true, { input, output, cost, ms: Date.now() - t0 });
    if (json) { const m = text.match(/\{[\s\S]*\}/); return { engine: 'claude', json: m ? JSON.parse(m[0]) : null, text }; }
    return { engine: 'claude', text };
  } catch (e) {
    log(feature, companyId, 'claude', false, { ms: Date.now() - t0, error: String(e.message).slice(0, 300) });
    const r = await fallback(); log(feature, companyId, 'rules', true);
    return { ...r, engine: 'rules', note: 'تعذّر الذكاء الاصطناعي — استُخدم المحرك القاعدي' };
  }
}
export function costs(ctx, { from, to } = {}) {
  if (!ctx.can('platform.view')) throw new HttpError(403, 'غير مصرح');
  const f = from ? new Date(from + 'T00:00:00+03:00').toISOString() : new Date(Date.now() - 30 * 864e5).toISOString();
  const t = to ? new Date(to + 'T23:59:59+03:00').toISOString() : now();
  const rows = q.all('SELECT * FROM ai_usage WHERE at BETWEEN ? AND ?', f, t);
  const claude = rows.filter((r) => r.engine === 'claude');
  const by = {}; for (const r of rows) { const k = r.feature; by[k] ||= { feature: k, calls: 0, claude: 0, rules: 0, failed: 0, cost_usd: 0 }; by[k].calls++; by[k][r.engine]++; if (!r.ok) by[k].failed++; by[k].cost_usd += r.cost_usd; }
  const days = {}; for (const r of claude) { const d = new Date(new Date(r.at).getTime() + 3 * 3600e3).toISOString().slice(0, 10); days[d] = (days[d] || 0) + r.cost_usd; }
  const total = claude.reduce((a, r) => a + r.cost_usd, 0);
  const revenue = q.get('SELECT COALESCE(SUM(platform_fee_halalas),0) s FROM invoices WHERE issued_at BETWEEN ? AND ?', f, t).s / 100;
  const c = config();
  const dayIdx = Math.max(1, new Date(Date.now() + 3 * 3600e3).getUTCDate());
  return { config: { ...c, key: c.key }, available: available(), spent_today: spentToday(), total_usd: total, calls: rows.length, claude_calls: claude.length, failures: rows.filter((r) => !r.ok).length,
    fallback_calls: rows.filter((r) => r.engine === 'rules').length, avg_cost: claude.length ? total / claude.length : 0, revenue_sar: revenue, cost_pct_of_revenue: revenue ? (total * 3.75) / revenue * 100 : null,
    month_projection_usd: q.get("SELECT COALESCE(SUM(cost_usd),0) s FROM ai_usage WHERE engine = 'claude' AND at >= ?", new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()).s / dayIdx * 30,
    by_feature: Object.values(by).sort((a, b) => b.cost_usd - a.cost_usd), daily: Object.entries(days).sort().map(([day, usd]) => ({ day, usd })) };
}
export function setCap(ctx, usd) {
  if (!ctx.can('platform.admin')) throw new HttpError(403, 'لمدير فيول آب');
  const v = Number(usd); if (!(v >= 0 && v <= 10000)) throw new HttpError(400, 'سقف غير صالح');
  setFlag(ctx, 'ai.daily_cap_usd', v); return { ok: true };
}
