// محوّلات مزوّدي التتبع: كل محوّل يحوّل رسالة المزوّد إلى الشكل الموحّد لفيول آب.
// الشكل الموحد: { serial, lat, lng, measured_at (ISO), speed_kmh, heading, accuracy_m, ignition, battery_pct, engine_hours, extra, msg_id }
// إضافة مزوّد جديد = إضافة دالة هنا وتسجيله في جدول tracking_providers (لا تغيير في بقية النظام).

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'on' || v === 'true' ? 1 : v === false || v === 0 || v === '0' || v === 'off' || v === 'false' ? 0 : null);
const iso = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v).toISOString(); // ثوانٍ أو ملّي ثانية
  const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const list = (body) => (Array.isArray(body) ? body : Array.isArray(body?.points) ? body.points : Array.isArray(body?.positions) ? body.positions : [body]);
const rest = (o, used) => { const x = {}; for (const [k, v] of Object.entries(o || {})) if (!used.includes(k)) x[k] = v; return Object.keys(x).length ? x : null; };

export const ADAPTERS = {
  /** الصيغة العامة لفيول آب (للمحاكاة ولأي مزوّد يرسل بصيغتنا) */
  generic: (body) => list(body).map((p) => ({
    serial: String(p.device_id ?? p.serial ?? p.imei ?? ''), lat: num(p.lat), lng: num(p.lng), measured_at: iso(p.measured_at ?? p.time ?? p.timestamp),
    speed_kmh: num(p.speed_kmh ?? p.speed), heading: num(p.heading ?? p.course), accuracy_m: num(p.accuracy_m ?? p.accuracy), ignition: bool(p.ignition),
    battery_pct: num(p.battery_pct ?? p.battery), engine_hours: num(p.engine_hours), extra: p.extra || rest(p, ['device_id', 'serial', 'imei', 'lat', 'lng', 'measured_at', 'time', 'timestamp', 'speed_kmh', 'speed', 'heading', 'course', 'accuracy_m', 'accuracy', 'ignition', 'battery_pct', 'battery', 'engine_hours', 'msg_id', 'id']),
    msg_id: p.msg_id ?? p.id ?? null,
  })),
  /** Traccar (خادم تتبع مفتوح يدعم أغلب الأجهزة): إعادة توجيه المواقع forward.url بصيغة JSON */
  traccar: (body) => list(body).map((b) => {
    const p = b.position || b; const d = b.device || {}; const a = p.attributes || {};
    return { serial: String(d.uniqueId ?? p.uniqueId ?? p.deviceId ?? ''), lat: num(p.latitude), lng: num(p.longitude), measured_at: iso(p.fixTime ?? p.deviceTime),
      speed_kmh: p.speed == null ? null : Math.round(num(p.speed) * 1.852 * 10) / 10 /* عقدة → كم/س */, heading: num(p.course), accuracy_m: num(p.accuracy),
      ignition: bool(a.ignition), battery_pct: num(a.batteryLevel), engine_hours: a.hours == null ? null : num(a.hours) / 3600000 /* ملّي ثانية → ساعات */,
      extra: rest(a, ['ignition', 'batteryLevel', 'hours']), msg_id: p.id != null ? `traccar:${p.id}` : null, valid_hint: p.valid };
  }),
  /** Flespi / أجهزة Teltonika وغيرها عبر flespi stream (مفاتيح بنقاط) */
  flespi: (body) => list(body).map((p) => ({
    serial: String(p.ident ?? p['device.id'] ?? ''), lat: num(p['position.latitude']), lng: num(p['position.longitude']), measured_at: iso(p.timestamp),
    speed_kmh: num(p['position.speed']), heading: num(p['position.direction']), accuracy_m: p['position.hdop'] == null ? null : num(p['position.hdop']) * 5,
    ignition: bool(p['engine.ignition.status']), battery_pct: num(p['battery.level']), engine_hours: num(p['engine.motorhours'] ?? p['vehicle.engine.motorhours']),
    extra: rest(p, ['ident', 'device.id', 'position.latitude', 'position.longitude', 'timestamp', 'position.speed', 'position.direction', 'position.hdop', 'engine.ignition.status', 'battery.level', 'engine.motorhours']),
    msg_id: p['message.id'] ?? null, valid_hint: p['position.valid'],
  })),
};
ADAPTERS.simulator = ADAPTERS.generic;

/** نقطة موقع صالحة؟ (غير صالحة = اتصال فقط يحدّث «آخر اتصال» دون «آخر موقع») */
export function validFix(p) {
  if (p.valid_hint === false) return false;
  if (p.lat == null || p.lng == null || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) return false;
  if (p.lat === 0 && p.lng === 0) return false;
  if (p.accuracy_m != null && p.accuracy_m > 500) return false;
  return true;
}
