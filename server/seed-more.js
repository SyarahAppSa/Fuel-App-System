// بيانات عرض للشركات الثانوية (مصنع الصفوة، أسطول الشرقية، ناقلات اليمامة، ناقلات النخبة) ورحلات في كل حالة،
// عبر خدمات النظام نفسها (نفس طريقة seedHistory). نسخة العرض فقط، وتتخطى نفسها إن وُجدت بياناتها.
import { q, uid, ML, nextNumber } from './db.js';
import { createSession, loadContext } from './auth.js';
import * as trips from './services/trips.js';
import * as docs from './services/documents.js';
import * as inv from './services/inventory.js';
import * as market from './services/market.js';
import * as booking from './services/booking.js';
import * as fuel from './services/fueling.js';
import { sampleAramcoPdf, makePng, PHOTO_COLORS } from './samples.js';

export async function seedMore() {
  const log = []; const tokens = [];
  const ctx = (email, companyId) => {
    const m = q.get('SELECT m.id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ? AND m.company_id = ? AND m.active = 1', email, companyId);
    if (!m) throw new Error('لا توجد عضوية ' + email);
    const t = createSession(m.user_id, m.id); tokens.push(t); return loadContext(t);
  };
  const day = (o) => new Date(Date.now() + o * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
  const step = async (name, skip, fn) => { if (skip) { log.push(`↷ ${name}`); return; } try { await fn(); log.push(`✓ ${name}`); } catch (e) { log.push(`✗ ${name}: ${e.message}`); } };
  const photo = (drv, tripId, kind, stopId, at) => {
    const f = docs.storeFile(drv, { buffer: makePng(320, 220, PHOTO_COLORS[kind]), originalname: kind + '.png', mimetype: 'image/png' }, 'trip_photo');
    trips.addPhoto(drv, tripId, { kind, stop_id: stopId, file_id: f.id, lat: 26.3 + Math.random() * 0.05, lng: 50.1 + Math.random() * 0.05, captured_at: at, client_op_id: uid('op_') });
  };
  /**
   * رحلة كاملة أو متوقفة عند مرحلة: new (بانتظار قبول الناقل) | accepted (بانتظار الإسناد) | assigned | moving (قيد التنفيذ) | delivered (بانتظار تأكيد المستلم) | done (مؤكدة ومغلقة)
   */
  const runTrip = ({ by, disp, drv, doc, rp, date, stop, driver, vehicle, liters, delivered = liters, upto = 'done', receiver }) => {
    const o = trips.createOrder(by, { route_price_id: rp, aramco_document_id: doc, date, window_start: '06:00', window_end: '14:00', stops: [stop], fuel_price_per_liter: 1.66, idempotency_key: uid('idem_') });
    if (upto === 'new') return o;
    trips.acceptTrip(disp, o.trip_id); if (upto === 'accepted') return o;
    trips.assignTrip(disp, o.trip_id, { vehicle_id: vehicle, driver_id: driver }); if (upto === 'assigned') return o;
    const ts = new Date(date + 'T05:10:00+03:00').getTime(); const T = (min) => new Date(Math.min(ts + min * 60000, Date.now() - 60000)).toISOString();
    trips.driverAdvance(drv, o.trip_id, { to: 'to_loading', captured_at: T(0) });
    trips.driverAdvance(drv, o.trip_id, { to: 'at_loading', captured_at: T(45) }); photo(drv, o.trip_id, 'before_loading', null, T(50));
    trips.driverAdvance(drv, o.trip_id, { to: 'loaded', loaded_liters: liters, measure_method: 'عداد محطة التحميل', captured_at: T(95) }); photo(drv, o.trip_id, 'after_loading', null, T(97));
    trips.driverAdvance(drv, o.trip_id, { to: 'to_delivery', captured_at: T(100) });
    if (upto === 'moving') return o;
    const s = q.get('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY seq LIMIT 1', o.trip_id);
    trips.driverAdvance(drv, o.trip_id, { to: 'at_site', captured_at: T(170) }); photo(drv, o.trip_id, 'before_unloading', s.id, T(175));
    trips.driverDeliverStop(drv, o.trip_id, s.id, { delivered_liters: delivered, measure_method: 'عداد الصهريج', captured_at: T(210) }); photo(drv, o.trip_id, 'after_unloading', s.id, T(212));
    q.run('UPDATE trips SET created_at = ?, accepted_at = ?, assigned_at = ? WHERE id = ?', T(-900), T(-860), T(-840), o.trip_id);
    q.run('UPDATE orders SET created_at = ? WHERE id = ?', T(-900), o.order_id);
    q.run('UPDATE trip_events SET received_at = COALESCE(captured_at, received_at) WHERE trip_id = ?', o.trip_id);
    if (upto === 'delivered') return o;
    trips.confirmStop(receiver, { id: s.id }, { ack: 'confirmed', note: 'استلام مطابق لعداد الصهريج' });
    return o;
  };
  /** مستند أرامكو جديد معتمد للعميل (الكميات في العرض تتجدد) */
  const freshDoc = async (who, num, lp, lpCode, lpName, liters) => {
    const ex = q.get("SELECT id FROM aramco_documents WHERE company_id = ? AND doc_number = ? AND status = 'approved'", who.companyId, num)?.id; if (ex) return ex;
    const pdf = sampleAramcoPdf({ docNumber: num, lpCode, lpName, liters, issue: day(-10), valid: day(50) });
    const d = await docs.uploadAramcoDocument(who, { buffer: pdf, originalname: `aramco-${num}.pdf`, mimetype: 'application/pdf' });
    docs.approveDocument(who, d.id, { doc_number: d.doc_number || num, loading_point_id: lp, product: 'diesel', quantity_liters: liters, issue_date: d.issue_date || day(-10), expiry_date: d.expiry_date || day(50) });
    return d.id;
  };
  const rate = (who, tripId, stars) => booking.rateTrip(who, tripId, { on_time: stars, communication: stars, documentation: Math.min(5, stars + 1), comment: stars >= 5 ? 'التزام ممتاز بالموعد' : 'جيد بشكل عام' });

  /* ---------- مصنع الصفوة (الدمام) مع أسطول الشرقية ---------- */
  await step('مصنع الصفوة: خزان، مستند أرامكو، محفظة، ورحلات بكل الحالات', !!q.get("SELECT 1 FROM trips t JOIN trip_stops s ON s.trip_id = t.id WHERE s.tank_id = 'tnk_21'"), async () => {
    const cli2 = ctx('client2@fuelapp.demo', 'co_cli2'); const car2 = ctx('carrier2@fuelapp.demo', 'co_car2'); const drv3 = ctx('driver3@fuelapp.demo', 'co_car2');
    if (!q.get("SELECT 1 FROM tanks WHERE id = 'tnk_21'")) {
      q.run("INSERT INTO tanks(id,company_id,site_id,code,name,product,capacity_ml,reorder_ml) VALUES ('tnk_21','co_cli2','sit_21','TNK-21','خزان المصنع الرئيسي','diesel',?,?)", ML(40000), ML(8000));
      inv.openingBalance(cli2, 'tnk_21', { liters: 9000, cost_per_liter: 1.66, note: 'رصيد افتتاحي عند بدء التشغيل على هجوم' });
    }
    if (!q.get("SELECT 1 FROM wallet_ledger WHERE company_id = 'co_cli2'")) {
      const tid = uid('wt_'); q.run("INSERT INTO wallet_topups(id,number,company_id,amount_halalas,bank_ref,status,requested_by,decided_at,decision_note) VALUES (?,?,'co_cli2',15000000,'TRX-DMM-55821','approved',?,?,'مطابق لكشف الحساب')", tid, nextNumber('topup', 'FA-TOP'), cli2.userId, new Date(Date.now() - 10 * 864e5).toISOString());
      q.run("INSERT INTO wallet_ledger(id,company_id,branch_id,kind,amount_halalas,ref_type,ref_id,note,created_by,created_at) VALUES (?,'co_cli2',NULL,'topup',15000000,'wallet_topup',?,'شحن المحفظة · تحويل بنكي',?,?)", uid('wl_'), tid, cli2.userId, new Date(Date.now() - 10 * 864e5).toISOString());
    }
    let doc = q.get("SELECT id FROM aramco_documents WHERE company_id = 'co_cli2' AND status = 'approved'")?.id;
    if (!doc) {
      const pdf = sampleAramcoPdf({ docNumber: 'SA-DMM-2026-220415', lpCode: 'DBP', lpName: 'Dammam Distribution Plant', liters: 90000, issue: day(-15), valid: day(45) });
      const d = await docs.uploadAramcoDocument(cli2, { buffer: pdf, originalname: 'aramco-SA-DMM-2026-220415.pdf', mimetype: 'application/pdf' });
      docs.approveDocument(cli2, d.id, { doc_number: d.doc_number || 'SA-DMM-2026-220415', loading_point_id: 'lp_dmm', product: 'diesel', quantity_liters: 90000, issue_date: d.issue_date || day(-15), expiry_date: d.expiry_date || day(45) });
      doc = d.id;
    }
    const base = { by: cli2, disp: car2, drv: drv3, doc, rp: 'rp_c2_dmm', stop: { site_id: 'sit_21', mode: 'tank', tank_id: 'tnk_21', quantity_liters: 15000 }, driver: 'drv_3', vehicle: 'veh_4', receiver: cli2 };
    const a = runTrip({ ...base, date: day(-9), liters: 15000, delivered: 14960 }); rate(cli2, a.trip_id, 5);
    const b = runTrip({ ...base, date: day(-4), liters: 15000 }); rate(cli2, b.trip_id, 4);
    runTrip({ ...base, date: day(0), liters: 15000, upto: 'moving' });
    runTrip({ ...base, date: day(1), liters: 12000, stop: { ...base.stop, quantity_liters: 12000 }, upto: 'accepted' });
    runTrip({ ...base, date: day(2), liters: 10000, stop: { ...base.stop, quantity_liters: 10000 }, upto: 'new' });
  });

  /* ---------- مصنع الصفوة: معدات وعمليات صرف من الخزان خلال الأيام الماضية ---------- */
  await step('مصنع الصفوة: معدات وعمليات تزويد', !q.get("SELECT 1 FROM tanks WHERE id = 'tnk_21'") || !!q.get("SELECT 1 FROM fuelings WHERE company_id = 'co_cli2'"), async () => {
    const add = (id, code, name, cat, serial, meter) => { if (!q.get('SELECT 1 FROM assets WHERE id = ?', id)) q.run(`INSERT INTO assets(id,company_id,code,name,category,fuel_type,plate_or_serial,project_id,site_id,cost_center_id,meter_type,per_tx_limit_ml,daily_limit_ml) VALUES (?,'co_cli2',?,?,?,'diesel',?,'prj_21','sit_21','cc_21',?,?,?)`, id, code, name, cat, serial, meter, ML(1500), ML(3000)); };
    add('ast_22', 'FLT-2201', 'رافعة شوكية تويوتا 5 طن', 'heavy_equipment', 'TY-5T-2201', 'hours');
    add('ast_23', 'BLR-2302', 'غلاية البخار الرئيسية', 'fixed', 'BLR-2302', 'hours');
    add('ast_24', 'TRK-2403', 'شاحنة نقل داخلي', 'vehicle', 'أ ر ص 2403', 'km');
    const st = JSON.parse(q.get("SELECT settings_json FROM companies WHERE id = 'co_cli2'").settings_json || '{}');
    q.run("UPDATE companies SET settings_json = ? WHERE id = 'co_cli2'", JSON.stringify({ ...st, allow_manual: true, allow_qr: true }));
    const sup = ctx('fuel2@fuelapp.demo', 'co_cli2');
    const meters = { ast_21: 4120, ast_22: 2210, ast_23: 8800, ast_24: 61200 };
    const plan = [[-9, 'ast_21', 180, 6], [-9, 'ast_22', 60, 8], [-8, 'ast_24', 120, 340], [-7, 'ast_23', 260, 18], [-6, 'ast_21', 150, 5], [-5, 'ast_22', 55, 7],
      [-4, 'ast_24', 110, 310], [-3, 'ast_23', 240, 16], [-2, 'ast_21', 170, 6], [-1, 'ast_22', 58, 8], [-1, 'ast_24', 125, 355], [0, 'ast_23', 230, 15]];
    for (const [d, asset, liters, inc] of plan) {
      meters[asset] += inc;
      const at = new Date(new Date(day(d) + 'T07:30:00+03:00').getTime() + Math.random() * 6 * 3600e3);
      const when = new Date(Math.min(at.getTime(), Date.now() - 120e3)).toISOString();
      const r = fuel.createFueling(sup, { client_op_id: uid('op_'), asset_id: asset, verification: 'manual', manual_reason: 'المعدة بدون شريحة NFC بعد', source_type: 'tank', source_id: 'tnk_21', quantity_liters: liters, meter_value: meters[asset], measure_source: 'pump_meter', captured_at: when });
      q.run('UPDATE fuelings SET created_at = ?, approved_at = COALESCE(approved_at, ?) WHERE id = ?', when, when, r.id);
      q.run("UPDATE fuel_movements SET created_at = ?, effective_at = ? WHERE ref_type = 'fueling' AND ref_id = ?", when, when, r.id);
    }
  });

  /* ---------- ناقلات اليمامة تخدم شركة الراسخ في الرياض ---------- */
  await step('ناقلات اليمامة: رحلات منفذة ومقيّمة وقيد التنفيذ', !!q.get("SELECT 1 FROM trips WHERE carrier_id = 'co_car5'"), async () => {
    const procure = ctx('procure1@fuelapp.demo', 'co_cli1'); const receiver = ctx('receiver1@fuelapp.demo', 'co_cli1');
    const car5 = ctx('carrier5@fuelapp.demo', 'co_car5'); const drv5 = ctx('driver5@fuelapp.demo', 'co_car5');
    const doc = await freshDoc(procure, 'SA-FLA-2026-131520', 'lp_ryd', 'RBP', 'Riyadh Distribution Plant', 80000);
    const tank = q.get("SELECT id, site_id FROM tanks WHERE company_id = 'co_cli1' AND product = 'diesel' ORDER BY id LIMIT 1");
    const base = { by: procure, disp: car5, drv: drv5, doc, rp: 'rp_c5_ryd', stop: { site_id: tank.site_id, mode: 'tank', tank_id: tank.id, quantity_liters: 8000 }, driver: 'drv_9', vehicle: 'veh_9', receiver };
    const a = runTrip({ ...base, date: day(-7), liters: 8000 }); rate(procure, a.trip_id, 4);
    runTrip({ ...base, date: day(-2), liters: 8000, delivered: 7980 }); // مؤكدة وبانتظار تقييم العميل
    runTrip({ ...base, date: day(0), liters: 8000, upto: 'moving' });
  });

  /* ---------- رحلة قيد التنفيذ لدى ناقلات الوسطى ---------- */
  await step('ناقلات الوسطى: رحلة قيد التنفيذ الآن', !!q.get("SELECT 1 FROM trips WHERE carrier_id = 'co_car1' AND status IN ('to_loading','at_loading','loaded','to_delivery','at_site')"), async () => {
    const procure = ctx('procure1@fuelapp.demo', 'co_cli1'); const disp = ctx('dispatch1@fuelapp.demo', 'co_car1');
    const busyV = new Set(q.all("SELECT vehicle_id v FROM trips WHERE vehicle_id IS NOT NULL AND status NOT IN ('delivered','closed','cancelled','rejected','under_review')").map((x) => x.v));
    const busyD = new Set(q.all("SELECT driver_id d FROM trips WHERE driver_id IS NOT NULL AND status NOT IN ('delivered','closed','cancelled','rejected','under_review')").map((x) => x.d));
    const held = new Set(q.all("SELECT target_id t FROM ops_holds WHERE status IN ('open','scheduled')").map((x) => x.t));
    const veh = q.all("SELECT id FROM vehicles WHERE company_id = 'co_car1' AND status = 'active'").map((x) => x.id).find((v) => !busyV.has(v) && !held.has(v));
    const drvRow = q.all("SELECT id, user_id FROM drivers WHERE company_id = 'co_car1' AND status = 'active' AND user_id IS NOT NULL").find((d) => !busyD.has(d.id) && !held.has(d.id));
    if (!veh || !drvRow) throw new Error('لا توجد مركبة أو سائق متاح');
    const drvCtx = (() => { const m = q.get("SELECT id FROM memberships WHERE user_id = ? AND company_id = 'co_car1'", drvRow.user_id); const t = createSession(drvRow.user_id, m.id); tokens.push(t); return loadContext(t); })();
    const doc = await freshDoc(procure, 'SA-FLA-2026-131520', 'lp_ryd', 'RBP', 'Riyadh Distribution Plant', 80000);
    const tank = q.get("SELECT id, site_id FROM tanks WHERE company_id = 'co_cli1' AND product = 'diesel' ORDER BY id LIMIT 1");
    runTrip({ by: procure, disp, drv: drvCtx, doc, rp: 'rp_c1_ryd', date: day(0), stop: { site_id: tank.site_id, mode: 'tank', tank_id: tank.id, quantity_liters: 9000 }, driver: drvRow.id, vehicle: veh, liters: 9000, upto: 'moving' });
  });

  /* ---------- رحلة بانتظار الإسناد وطلب عرض سعر لدى ناقلات الوسطى ---------- */
  await step('ناقلات الوسطى: رحلة بانتظار الإسناد', !!q.get("SELECT 1 FROM trips WHERE carrier_id = 'co_car1' AND status = 'awaiting_assignment'"), async () => {
    const procure = ctx('procure1@fuelapp.demo', 'co_cli1'); const disp = ctx('dispatch1@fuelapp.demo', 'co_car1');
    const doc = await freshDoc(procure, 'SA-FLA-2026-131520', 'lp_ryd', 'RBP', 'Riyadh Distribution Plant', 80000);
    const tank = q.get("SELECT id, site_id FROM tanks WHERE company_id = 'co_cli1' AND product = 'diesel' ORDER BY id LIMIT 1");
    runTrip({ by: procure, disp, drv: null, doc, rp: 'rp_c1_ryd', date: day(1), stop: { site_id: tank.site_id, mode: 'tank', tank_id: tank.id, quantity_liters: 10000 }, liters: 10000, upto: 'accepted' });
  });

  /* ---------- طلب عرض سعر لناقلات النخبة (لا سعر منشور على المسار) ---------- */
  await step('طلب عرض سعر لناقلات النخبة', !!q.get("SELECT 1 FROM quote_requests WHERE carrier_id = 'co_car4'"), async () => {
    const procure = ctx('procure1@fuelapp.demo', 'co_cli1');
    const site = q.get("SELECT id FROM sites WHERE company_id = 'co_cli1' AND city = 'الرياض' ORDER BY id LIMIT 1");
    market.requestQuote(procure, { carrier_id: 'co_car4', site_id: site.id, loading_point_id: 'lp_ryd', product: 'diesel', quantity_liters: 20000, date: day(3), window_start: '06:00', window_end: '12:00' });
  });

  for (const t of tokens) q.run('DELETE FROM sessions WHERE token = ?', t);
  return log;
}
