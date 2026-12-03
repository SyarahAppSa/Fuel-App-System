-- فيول آب | نموذج البيانات - المرحلة الأولى
-- الوحدات: الكميات بالملّيلتر (INTEGER)، المبالغ بالهللة (INTEGER)، الأوقات ISO-8601 UTC وتعرض بتوقيت الرياض
PRAGMA foreign_keys = ON;

-- ========== الحسابات والعضويات ==========
CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('client','carrier','supplier','platform')),
  name_ar TEXT NOT NULL,
  name_en TEXT,
  cr_number TEXT,
  vat_number TEXT,
  city TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended','rejected')),
  is_demo INTEGER NOT NULL DEFAULT 1,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- مستخدم واحد قد ينتمي لعدة شركات بصلاحيات مستقلة
CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  company_id TEXT NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL CHECK (role IN ('client_admin','procurement','project_manager','fuel_supervisor','finance',
                                     'carrier_admin','dispatcher','driver','site_receiver','platform_admin','platform_ops','platform_reviewer','platform_support','supplier_admin','hr_officer','employee','storekeeper','line_manager')),
  scope_project_id TEXT,
  scope_site_id TEXT,
  approval_limit_halalas INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, company_id, role)
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  membership_id TEXT NOT NULL REFERENCES memberships(id),
  expires_at TEXT NOT NULL
);

-- ========== الملفات الخاصة ==========
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL,              -- aramco_doc | trip_photo | company_doc | meter_photo
  original_name TEXT,
  mime TEXT,
  size INTEGER,
  storage_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  scan_status TEXT NOT NULL DEFAULT 'clean',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS file_access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id TEXT NOT NULL REFERENCES files(id),
  user_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  action TEXT NOT NULL,            -- view | download
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS company_documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  doc_type TEXT NOT NULL,          -- cr | vat | transport_license | insurance | ...
  number TEXT,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  note TEXT
);

-- ========== هيكل الشركة العميلة ==========
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), name TEXT NOT NULL, city TEXT
);
CREATE TABLE IF NOT EXISTS cost_centers (
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), code TEXT NOT NULL, name TEXT NOT NULL,
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  branch_id TEXT REFERENCES branches(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  cost_center_id TEXT REFERENCES cost_centers(id),
  budget_ml INTEGER,
  budget_halalas INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  UNIQUE (company_id, code)
);
CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  project_id TEXT REFERENCES projects(id),
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  lat REAL, lng REAL,
  receiver_name TEXT, receiver_phone TEXT, access_notes TEXT
);
CREATE TABLE IF NOT EXISTS tanks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  site_id TEXT NOT NULL REFERENCES sites(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  product TEXT NOT NULL,
  capacity_ml INTEGER NOT NULL,
  reorder_ml INTEGER NOT NULL DEFAULT 0,
  reading_source TEXT NOT NULL DEFAULT 'manual',
  responsible_user_id TEXT,
  UNIQUE (company_id, code)
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  code TEXT NOT NULL,              -- الرقم الداخلي
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('heavy_equipment','generator','vehicle','fixed')),
  fuel_type TEXT NOT NULL,
  plate_or_serial TEXT,
  project_id TEXT REFERENCES projects(id),
  site_id TEXT REFERENCES sites(id),
  cost_center_id TEXT REFERENCES cost_centers(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','maintenance')),
  tank_capacity_ml INTEGER,
  meter_type TEXT NOT NULL DEFAULT 'none' CHECK (meter_type IN ('km','hours','none')),
  per_tx_limit_ml INTEGER,
  daily_limit_ml INTEGER,
  monthly_limit_ml INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (company_id, code)
);
-- سجل نقل الأصل بين المشاريع بتاريخ نفاذ
CREATE TABLE IF NOT EXISTS asset_assignments (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  project_id TEXT, site_id TEXT, cost_center_id TEXT,
  effective_from TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ========== شرائح NFC ==========
CREATE TABLE IF NOT EXISTS nfc_tags (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  uid TEXT NOT NULL UNIQUE,        -- المعرف التقني (غير دال على العميل أو المعدة)
  display_no TEXT NOT NULL,        -- الرقم الظاهر للإدارة
  batch_no TEXT,
  status TEXT NOT NULL DEFAULT 'in_custody'
    CHECK (status IN ('in_custody','pending_activation','active','suspended','lost','damaged','replaced')),
  asset_id TEXT REFERENCES assets(id),
  custodian_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- شريحة نشطة واحدة لكل أصل
CREATE UNIQUE INDEX IF NOT EXISTS ux_one_active_tag_per_asset ON nfc_tags(asset_id) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS nfc_tag_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tag_id TEXT REFERENCES nfc_tags(id),
  company_id TEXT NOT NULL,
  uid TEXT,
  asset_id TEXT,
  action TEXT NOT NULL,            -- issue | bind | activate | suspend | lost | damaged | replace | unbind | read | rejected
  result TEXT,
  reason TEXT,
  by_user TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ========== الناقلون والأسطول والتسعير ==========
CREATE TABLE IF NOT EXISTS loading_points (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, city TEXT NOT NULL, lat REAL, lng REAL
);
CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  plate TEXT NOT NULL,
  capacity_ml INTEGER NOT NULL,
  products TEXT NOT NULL,          -- قائمة مفصولة بفواصل
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','suspended')),
  docs_valid_until TEXT,
  UNIQUE (company_id, plate)
);
CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT REFERENCES users(id),
  name TEXT NOT NULL,
  phone TEXT,
  license_no TEXT,
  license_expiry TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended'))
);
CREATE TABLE IF NOT EXISTS carrier_coverage (
  id TEXT PRIMARY KEY,
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK (kind IN ('loading','delivery')),
  ref TEXT NOT NULL,               -- loading_point_id أو المدينة
  UNIQUE (carrier_id, kind, ref)
);
CREATE TABLE IF NOT EXISTS route_prices (
  id TEXT PRIMARY KEY,
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  delivery_city TEXT NOT NULL,
  product TEXT NOT NULL,
  pricing_type TEXT NOT NULL CHECK (pricing_type IN ('fixed','per_1000l')),
  price_halalas INTEGER NOT NULL,
  waiting_fee_halalas_per_hour INTEGER NOT NULL DEFAULT 0,
  cancel_fee_halalas INTEGER NOT NULL DEFAULT 0,
  free_waiting_hours INTEGER NOT NULL DEFAULT 2,
  accept_within_minutes INTEGER NOT NULL DEFAULT 120,
  active INTEGER NOT NULL DEFAULT 1
);

-- ========== مستند أرامكو ==========
CREATE TABLE IF NOT EXISTS aramco_documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  file_id TEXT NOT NULL REFERENCES files(id),
  version INTEGER NOT NULL DEFAULT 1,
  doc_number TEXT,
  loading_point_id TEXT REFERENCES loading_points(id),
  product TEXT,
  authorized_ml INTEGER,
  issue_date TEXT,
  expiry_date TEXT,
  extraction_json TEXT,            -- الحقول المستخرجة ودرجة الثقة
  duplicate_of TEXT,               -- عند رفع نفس الملف مرة أخرى
  status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review','approved','rejected')),
  approved_by TEXT,
  approved_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_doc_number ON aramco_documents(company_id, doc_number) WHERE status = 'approved';

-- ========== الطلب والرحلة ==========
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  project_id TEXT REFERENCES projects(id),
  created_by TEXT NOT NULL,
  product TEXT NOT NULL,
  quantity_ml INTEGER NOT NULL,
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  aramco_document_id TEXT REFERENCES aramco_documents(id),
  requested_date TEXT NOT NULL,
  window_start TEXT, window_end TEXT,
  carrier_id TEXT REFERENCES companies(id),
  route_price_id TEXT,
  price_snapshot_json TEXT,        -- نسخة السعر المتفق عليه والشروط
  transport_halalas INTEGER,
  fuel_price_halalas_per_l INTEGER, -- سعر لتر الوقود إن كان معلومًا (NULL = غير متوفر)
  status TEXT NOT NULL DEFAULT 'pending_carrier'
    CHECK (status IN ('pending_carrier','accepted','in_progress','completed','cancelled','rejected')),
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL REFERENCES orders(id),
  company_id TEXT NOT NULL REFERENCES companies(id),     -- العميل
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  vehicle_id TEXT REFERENCES vehicles(id),
  driver_id TEXT REFERENCES drivers(id),
  status TEXT NOT NULL DEFAULT 'awaiting_acceptance' CHECK (status IN (
    'awaiting_acceptance','awaiting_assignment','assigned','to_loading','at_loading','loaded',
    'to_delivery','at_site','delivered','under_review','closed','cancelled','rejected','on_hold')),
  planned_start TEXT NOT NULL,
  planned_end TEXT NOT NULL,
  window_start TEXT, window_end TEXT,
  accept_deadline TEXT,
  loaded_ml INTEGER,
  load_measure_method TEXT,
  reject_reason TEXT,
  cancel_reason TEXT,
  accepted_at TEXT, assigned_at TEXT, loaded_at TEXT, delivered_at TEXT, closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_trips_company ON trips(company_id, status);
CREATE INDEX IF NOT EXISTS ix_trips_carrier ON trips(carrier_id, status);
CREATE INDEX IF NOT EXISTS ix_trips_vehicle ON trips(vehicle_id, planned_start);

-- نقطة تسليم (رحلة واحدة قد تخدم عدة مواقع)
CREATE TABLE IF NOT EXISTS trip_stops (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  seq INTEGER NOT NULL,
  site_id TEXT NOT NULL REFERENCES sites(id),
  mode TEXT NOT NULL CHECK (mode IN ('tank','direct')),  -- إلى خزان أو تزويد مباشر للمعدات
  tank_id TEXT REFERENCES tanks(id),
  requested_ml INTEGER NOT NULL,
  delivered_ml INTEGER,
  returned_ml INTEGER,
  measure_method TEXT,
  receiver_name TEXT, receiver_phone TEXT, access_notes TEXT,
  receiver_ack TEXT CHECK (receiver_ack IN ('confirmed','disputed')),
  receiver_ack_by TEXT,
  receiver_ack_at TEXT,
  receiver_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','arrived','delivered','confirmed','disputed')),
  receipt_token TEXT UNIQUE,       -- رابط محدود الصلاحية لمستلم الموقع
  arrived_at TEXT,
  delivered_at TEXT
);

CREATE TABLE IF NOT EXISTS trip_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  stop_id TEXT,
  type TEXT NOT NULL,
  from_status TEXT, to_status TEXT,
  actor_user_id TEXT,
  actor_role TEXT,
  note TEXT,
  lat REAL, lng REAL,
  captured_at TEXT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  client_op_id TEXT UNIQUE         -- يمنع تكرار الحدث عند المزامنة
);

CREATE TABLE IF NOT EXISTS trip_photos (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  stop_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('before_loading','after_loading','before_unloading','after_unloading')),
  file_id TEXT NOT NULL REFERENCES files(id),
  driver_id TEXT,
  lat REAL, lng REAL,
  captured_at TEXT,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  client_op_id TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS assignment_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  carrier_id TEXT, vehicle_id TEXT, driver_id TEXT,
  action TEXT NOT NULL,           -- offered | accepted | rejected | assigned | reassigned | released
  reason TEXT,
  by_user TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ========== المخزون (دفتر حركات موحد) ==========
-- دفعة وقود: ناتجة عن تسليم رحلة. وضع direct يعني رصيدًا مخصصًا للتزويد المباشر لا يدخل خزانًا
CREATE TABLE IF NOT EXISTS fuel_batches (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  trip_stop_id TEXT UNIQUE REFERENCES trip_stops(id),
  site_id TEXT NOT NULL REFERENCES sites(id),
  mode TEXT NOT NULL CHECK (mode IN ('tank','direct')),
  product TEXT NOT NULL,
  quantity_ml INTEGER NOT NULL,
  fuel_cost_halalas INTEGER,       -- NULL = غير متوفرة
  transport_cost_halalas INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS fuel_movements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK (kind IN ('opening','receipt','issue','transfer_out','transfer_in','return','adjustment','reversal','direct_allocation')),
  tank_id TEXT REFERENCES tanks(id),
  batch_id TEXT REFERENCES fuel_batches(id),
  quantity_ml INTEGER NOT NULL,    -- موجب = دخول، سالب = خروج
  cost_halalas INTEGER,            -- NULL = تكلفة غير متوفرة
  ref_type TEXT, ref_id TEXT,
  related_movement_id TEXT,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected')),
  note TEXT,
  created_by TEXT,
  approved_by TEXT,
  effective_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((tank_id IS NOT NULL) <> (batch_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ix_mov_tank ON fuel_movements(tank_id, status);
CREATE INDEX IF NOT EXISTS ix_mov_batch ON fuel_movements(batch_id, status);

CREATE TABLE IF NOT EXISTS stock_counts (
  id TEXT PRIMARY KEY,
  tank_id TEXT NOT NULL REFERENCES tanks(id),
  company_id TEXT NOT NULL,
  book_ml INTEGER NOT NULL,
  measured_ml INTEGER NOT NULL,
  variance_ml INTEGER NOT NULL,
  counted_by TEXT,
  counted_at TEXT NOT NULL,
  adjustment_movement_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))
);

-- ========== عمليات تزويد الأصول ==========
CREATE TABLE IF NOT EXISTS fuelings (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,     -- رقم العملية الفريد
  company_id TEXT NOT NULL REFERENCES companies(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  tag_id TEXT REFERENCES nfc_tags(id),
  verification TEXT NOT NULL CHECK (verification IN ('nfc','qr','manual')),
  source_type TEXT NOT NULL CHECK (source_type IN ('tank','batch')),
  tank_id TEXT REFERENCES tanks(id),
  batch_id TEXT REFERENCES fuel_batches(id),
  trip_id TEXT REFERENCES trips(id),
  operator_user_id TEXT NOT NULL,
  quantity_ml INTEGER NOT NULL,
  measure_source TEXT NOT NULL DEFAULT 'manual',  -- manual | pump_meter | connected
  meter_type TEXT, meter_value REAL, meter_unit TEXT,
  meter_photo_file_id TEXT,
  -- لقطة التخصيص وقت التنفيذ (تحافظ على التقارير التاريخية بعد نقل الأصل)
  project_id TEXT, site_id TEXT, cost_center_id TEXT,
  product TEXT NOT NULL,
  cost_halalas INTEGER,            -- NULL = غير متوفرة
  status TEXT NOT NULL CHECK (status IN ('draft','approved','rejected','reversed')),
  exception_flag TEXT,
  reject_reason TEXT,
  movement_id TEXT,
  corrects_fueling_id TEXT REFERENCES fuelings(id),
  client_op_id TEXT NOT NULL UNIQUE,
  captured_at TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_fuel_asset ON fuelings(asset_id, created_at);
CREATE INDEX IF NOT EXISTS ix_fuel_company ON fuelings(company_id, created_at);

-- محاولات التفويض (المقبولة والمرفوضة)
CREATE TABLE IF NOT EXISTS authorization_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id TEXT NOT NULL,
  uid TEXT, tag_id TEXT, asset_id TEXT,
  operator_user_id TEXT,
  result TEXT NOT NULL,            -- authorized | rejected
  reasons_json TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ========== الاستثناءات والموافقات ==========
CREATE TABLE IF NOT EXISTS exceptions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  type TEXT NOT NULL,              -- quantity_variance | missing_proof | alt_verification | stock_variance | eligibility_change
  ref_type TEXT NOT NULL, ref_id TEXT NOT NULL,
  title TEXT NOT NULL,
  details_json TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected')),
  decided_by TEXT, decided_at TEXT, decision_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ========== التدقيق والإشعارات والتكرار ==========
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id TEXT, user_id TEXT, membership_role TEXT,
  action TEXT NOT NULL, entity TEXT, entity_id TEXT, data_json TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id TEXT NOT NULL,
  role TEXT,
  title TEXT NOT NULL, body TEXT, link TEXT,
  source_key TEXT UNIQUE,          -- مرتبط بالعملية المعتمدة: إعادة المحاولة لا تكرر الإشعار
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);

-- ========== العقود والباقات وحجز السعة (نسخة الشركات) ==========
-- عقد شهري أو سنوي بين عميل وناقل: أسعار حسب المسار، سعة مضمونة، مستوى خدمة، تجديد، وشروط ناقل بديل
CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  type TEXT NOT NULL CHECK (type IN ('monthly','annual')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  guaranteed_trips_per_month INTEGER NOT NULL DEFAULT 0,
  sla_on_time_pct INTEGER NOT NULL DEFAULT 95,
  delivery_window_hours INTEGER NOT NULL DEFAULT 8,
  auto_renew INTEGER NOT NULL DEFAULT 0,
  allow_backup_carrier INTEGER NOT NULL DEFAULT 0,
  max_backup_price_diff_pct INTEGER,
  status TEXT NOT NULL DEFAULT 'pending_carrier' CHECK (status IN ('pending_carrier','active','rejected','terminated')),
  notes TEXT,
  created_by TEXT, accepted_by TEXT, accepted_at TEXT, decision_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS contract_rates (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id),
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  delivery_city TEXT NOT NULL,
  product TEXT NOT NULL,
  pricing_type TEXT NOT NULL CHECK (pricing_type IN ('fixed','per_1000l')),
  price_halalas INTEGER NOT NULL,
  waiting_fee_halalas_per_hour INTEGER NOT NULL DEFAULT 0,
  cancel_fee_halalas INTEGER NOT NULL DEFAULT 0,
  free_waiting_hours INTEGER NOT NULL DEFAULT 2,
  accept_within_minutes INTEGER NOT NULL DEFAULT 60
);

-- باقة رحلات مدفوعة مسبقًا: الرصيد يُحجز عند الطلب، ويُخصم عند التسليم، ويعود عند الإلغاء/الرفض
CREATE TABLE IF NOT EXISTS trip_packages (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  contract_id TEXT REFERENCES contracts(id),
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  delivery_city TEXT NOT NULL,
  product TEXT NOT NULL,
  max_liters_per_trip_ml INTEGER NOT NULL,
  total_trips INTEGER NOT NULL CHECK (total_trips > 0),
  price_halalas INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  late_cancel_consumes INTEGER NOT NULL DEFAULT 1,  -- إلغاء بعد قبول الناقل يخصم الرحلة
  status TEXT NOT NULL DEFAULT 'pending_carrier' CHECK (status IN ('pending_carrier','active','rejected','cancelled')),
  created_by TEXT, accepted_by TEXT, accepted_at TEXT, decision_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS package_allocations (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES trip_packages(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  trips INTEGER NOT NULL CHECK (trips >= 0),
  UNIQUE (package_id, project_id)
);
CREATE TABLE IF NOT EXISTS package_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  package_id TEXT NOT NULL REFERENCES trip_packages(id),
  trip_id TEXT NOT NULL REFERENCES trips(id),
  project_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('reserve','consume','release')),
  note TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (package_id, trip_id, kind)            -- لا خصم ولا حجز مزدوج للرحلة نفسها
);

-- حجز سعة: عدد رحلات لمنطقة ومنتج خلال فترة، موزعة على مشاريع العميل، ويؤكدها الناقل بعد فحص سعته
CREATE TABLE IF NOT EXISTS capacity_reservations (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  contract_id TEXT REFERENCES contracts(id),
  delivery_city TEXT NOT NULL,
  product TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  trips INTEGER NOT NULL CHECK (trips > 0),
  status TEXT NOT NULL DEFAULT 'pending_carrier' CHECK (status IN ('pending_carrier','confirmed','rejected','cancelled')),
  created_by TEXT, confirmed_by TEXT, confirmed_at TEXT, decision_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS capacity_allocations (
  id TEXT PRIMARY KEY,
  reservation_id TEXT NOT NULL REFERENCES capacity_reservations(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  trips INTEGER NOT NULL CHECK (trips >= 0),
  UNIQUE (reservation_id, project_id)
);

-- ========== مركز التشغيل: عروض الطلب لعدة ناقلين، الفوترة، المستحقات، المتابعة، التوريد ==========
-- كل ناقل وصله الطلب له سطر واحد: الطلب يُحسب مرة في المنصة ومرة واحدة واردة لكل ناقل
CREATE TABLE IF NOT EXISTS order_offers (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  route_price_id TEXT,
  quote_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','withdrawn','expired')),
  deadline TEXT,
  sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  responded_at TEXT,
  responded_by TEXT,
  reason TEXT,
  UNIQUE (order_id, carrier_id)
);
CREATE INDEX IF NOT EXISTS ix_offers_carrier ON order_offers(carrier_id, status);

-- فاتورة العميل لكل رحلة مسلّمة (الباقات مفوترة مسبقًا)
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  trip_id TEXT NOT NULL UNIQUE REFERENCES trips(id),
  transport_halalas INTEGER NOT NULL,
  platform_fee_halalas INTEGER NOT NULL,
  vat_halalas INTEGER NOT NULL,
  total_halalas INTEGER NOT NULL,
  paid_halalas INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','partially_paid','paid','void')),
  issued_at TEXT NOT NULL,
  due_at TEXT,
  paid_at TEXT
);
-- مستحق الناقل لكل رحلة مسلّمة
CREATE TABLE IF NOT EXISTS carrier_settlements (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  trip_id TEXT NOT NULL UNIQUE REFERENCES trips(id),
  amount_halalas INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid')),
  due_at TEXT NOT NULL,
  paid_at TEXT, paid_by TEXT
);
-- متابعة تشغيلية يعيّنها الأدمن على طلب أو رحلة
CREATE TABLE IF NOT EXISTS follow_ups (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('order','trip','company','document')),
  entity_id TEXT NOT NULL,
  assignee_user_id TEXT REFERENCES users(id),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at TEXT
);
-- عروض موردي الوقود (سوق التوريد مع النقل)
CREATE TABLE IF NOT EXISTS supply_offers (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  supplier_id TEXT NOT NULL REFERENCES companies(id),
  client_id TEXT NOT NULL REFERENCES companies(id),
  order_id TEXT REFERENCES orders(id),
  carrier_id TEXT REFERENCES companies(id),
  product TEXT NOT NULL,
  quantity_ml INTEGER NOT NULL,
  fuel_price_halalas_per_l INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','delivered','expired')),
  invoiced_halalas INTEGER NOT NULL DEFAULT 0,
  paid_halalas INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  responded_at TEXT
);

-- ========== اختيار شركة النقل: طلبات عروض الأسعار والناقلون المفضلون ==========
CREATE TABLE IF NOT EXISTS quote_requests (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  delivery_city TEXT NOT NULL,
  site_id TEXT REFERENCES sites(id),
  product TEXT NOT NULL,
  quantity_ml INTEGER NOT NULL,
  requested_date TEXT NOT NULL,
  window_start TEXT, window_end TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','quoted','declined','used','expired')),
  price_halalas INTEGER,           -- أجرة النقل الإجمالية المعروضة للطلب
  valid_until TEXT,
  earliest_date TEXT,
  carrier_note TEXT,
  created_by TEXT, responded_by TEXT, responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS favorite_carriers (
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (client_id, carrier_id)
);

-- ========== الدفعة الأولى: تجربة الحجز ==========
-- ترتيب الناقلين المفضلين لكل مشروع (المفضلون على مستوى الشركة في favorite_carriers)
CREATE TABLE IF NOT EXISTS preferred_carriers (
  client_id TEXT NOT NULL REFERENCES companies(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  priority INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  PRIMARY KEY (client_id, project_id, carrier_id)
);
-- تقييم بعد رحلة موثقة ومؤكدة
CREATE TABLE IF NOT EXISTS trip_ratings (
  trip_id TEXT PRIMARY KEY REFERENCES trips(id),
  client_id TEXT NOT NULL REFERENCES companies(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  on_time INTEGER NOT NULL CHECK (on_time BETWEEN 1 AND 5),
  communication INTEGER NOT NULL CHECK (communication BETWEEN 1 AND 5),
  documentation INTEGER NOT NULL CHECK (documentation BETWEEN 1 AND 5),
  comment TEXT,
  rated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- عرض بديل من الناقل: موعد أو سعة مختلفة مع السعر؛ لا يُثبت الحجز إلا بقبول العميل
CREATE TABLE IF NOT EXISTS offer_counters (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  carrier_id TEXT NOT NULL REFERENCES companies(id),
  proposed_date TEXT,
  window_start TEXT, window_end TEXT,
  proposed_ml INTEGER,
  price_halalas INTEGER NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','superseded')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_by TEXT, decided_at TEXT, decision_note TEXT
);

-- ===== إعادة الهيكلة: الموقع والمعدات =====
CREATE TABLE IF NOT EXISTS recurring_orders (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  site_id TEXT NOT NULL REFERENCES sites(id),
  tank_id TEXT REFERENCES tanks(id),
  mode TEXT NOT NULL DEFAULT 'tank' CHECK (mode IN ('tank','direct')),
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  product TEXT NOT NULL,
  carrier_id TEXT REFERENCES companies(id),
  quantity_ml INTEGER NOT NULL,
  every_days INTEGER NOT NULL CHECK (every_days BETWEEN 1 AND 60),
  window_start TEXT, window_end TEXT,
  next_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  last_order_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS maintenance_plans (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  title TEXT NOT NULL,
  every_value REAL NOT NULL,          -- كل كم ساعة تشغيل / كم كيلومتر
  last_done_value REAL NOT NULL DEFAULT 0,
  last_done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS maintenance_events (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES maintenance_plans(id),
  company_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  meter_value REAL,
  note TEXT,
  done_by TEXT,
  done_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ===== المستخدمون والدعوات =====
CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  email TEXT NOT NULL,
  name TEXT,
  phone TEXT,
  role TEXT NOT NULL,
  scope_branch_id TEXT,
  scope_project_id TEXT,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked','expired')),
  invited_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  membership_id TEXT
);

-- ===== نقاط تحميل أرامكو المؤهلة لكل عميل =====
CREATE TABLE IF NOT EXISTS client_loading_points (
  client_id TEXT NOT NULL REFERENCES companies(id),
  loading_point_id TEXT NOT NULL REFERENCES loading_points(id),
  products TEXT NOT NULL,           -- أنواع الوقود المؤهلة مفصولة بفواصل
  aramco_customer_no TEXT,
  PRIMARY KEY (client_id, loading_point_id)
);

-- ===== المحفظة: حساب رئيسي وفروع، دفتر حركات غير قابل للتعديل =====
CREATE TABLE IF NOT EXISTS wallet_ledger (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  branch_id TEXT,                   -- NULL = المحفظة الرئيسية
  kind TEXT NOT NULL CHECK (kind IN ('topup','allocate','return','hold','release','capture','withdraw')),
  amount_halalas INTEGER NOT NULL,  -- موجب يزيد المتاح، سالب ينقصه
  ref_type TEXT, ref_id TEXT,
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_wallet_company ON wallet_ledger(company_id, branch_id);
CREATE TABLE IF NOT EXISTS wallet_topups (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  amount_halalas INTEGER NOT NULL CHECK (amount_halalas > 0),
  method TEXT NOT NULL DEFAULT 'bank_transfer',
  bank_ref TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by TEXT, decided_by TEXT, decided_at TEXT, decision_note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ===== الدفع الآجل =====
CREATE TABLE IF NOT EXISTS credit_accounts (
  company_id TEXT PRIMARY KEY REFERENCES companies(id),
  limit_halalas INTEGER NOT NULL CHECK (limit_halalas >= 0),
  terms_days INTEGER NOT NULL CHECK (terms_days BETWEEN 1 AND 180),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  approved_by TEXT, approved_at TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS credit_branch_caps (
  company_id TEXT NOT NULL REFERENCES companies(id),
  branch_id TEXT NOT NULL REFERENCES branches(id),
  cap_halalas INTEGER NOT NULL CHECK (cap_halalas >= 0),
  PRIMARY KEY (company_id, branch_id)
);

-- ===== تفويض الحجز لدى أرامكو =====
CREATE TABLE IF NOT EXISTS aramco_authorizations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  aramco_customer_no TEXT NOT NULL,
  authorized_name TEXT NOT NULL,
  letter_file_id TEXT,
  branches TEXT,                    -- فروع مشمولة (فارغ = كل الفروع)
  loading_points TEXT,              -- نقاط مشمولة (فارغ = كل النقاط المؤهلة)
  valid_until TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','revoked')),
  submitted_by TEXT, reviewed_by TEXT, reviewed_at TEXT, review_note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ===== أوامر الشراء المفتوحة =====
CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  po_ref TEXT NOT NULL,                 -- رقم أمر الشراء لدى العميل
  title TEXT,
  supplier TEXT,
  product TEXT NOT NULL,
  total_ml INTEGER NOT NULL CHECK (total_ml > 0),
  price_halalas_per_l INTEGER,
  valid_from TEXT, valid_to TEXT NOT NULL,
  alert_pct INTEGER NOT NULL DEFAULT 20,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','closed')),
  note TEXT,
  created_by TEXT, closed_by TEXT, closed_at TEXT, close_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS po_allocations (
  po_id TEXT NOT NULL REFERENCES purchase_orders(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  allocated_ml INTEGER NOT NULL CHECK (allocated_ml > 0),
  PRIMARY KEY (po_id, project_id)
);

-- ===== رحلات توزيع الوقود الداخلية (صهريج الشركة: تحميل ← صرف على المعدات ← مرتجع ← مطابقة) =====
CREATE TABLE IF NOT EXISTS dist_trips (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  bowser_id TEXT NOT NULL REFERENCES tanks(id),          -- الصهريج (خزان متنقل)
  source_tank_id TEXT NOT NULL REFERENCES tanks(id),     -- خزان المستودع الذي حُمّل منه ويُرجع إليه
  driver_user_id TEXT REFERENCES users(id),
  project_id TEXT REFERENCES projects(id),               -- مشروع الرحلة
  product TEXT NOT NULL,
  loaded_ml INTEGER NOT NULL CHECK (loaded_ml > 0),
  out_at TEXT NOT NULL,
  returned_ml INTEGER, return_at TEXT,
  dispensed_ml INTEGER, variance_ml INTEGER, variance_pct REAL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed_ok','closed_review','approved','cancelled')),
  opened_by TEXT, closed_by TEXT, approved_by TEXT, approved_at TEXT, approve_reason TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ===== رموز QR للمعدات والخزانات =====
CREATE TABLE IF NOT EXISTS qr_codes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK (kind IN ('asset','tank')),
  ref_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  issued_by TEXT, issued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  disabled_by TEXT, disabled_at TEXT, disable_reason TEXT,
  prints INTEGER NOT NULL DEFAULT 0, last_printed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_qr_ref ON qr_codes(kind, ref_id, status);

-- ===== أرصدة المعدات (لترات مخصصة لكل معدة) =====
CREATE TABLE IF NOT EXISTS asset_balance_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  kind TEXT NOT NULL CHECK (kind IN ('set','import','fueling','correction')),
  before_ml INTEGER, after_ml INTEGER, delta_ml INTEGER NOT NULL,
  reason TEXT, ref_id TEXT, batch_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_abm_asset ON asset_balance_moves(asset_id, created_at);
-- رصيد الفرع أو الشركة الذي تُوزّع منه أرصدة المعدات (اختياري؛ branch_id = '' يعني الشركة)
CREATE TABLE IF NOT EXISTS balance_pools (
  company_id TEXT NOT NULL REFERENCES companies(id),
  branch_id TEXT NOT NULL DEFAULT '',
  pool_ml INTEGER NOT NULL CHECK (pool_ml >= 0),
  updated_by TEXT, updated_at TEXT,
  PRIMARY KEY (company_id, branch_id)
);

-- جلسات دعم الأدمن داخل حسابات العملاء: مؤقتة، مقيدة بشركة واحدة، للمشاهدة افتراضيًا
CREATE TABLE IF NOT EXISTS support_sessions (
  id TEXT PRIMARY KEY, admin_user_id TEXT NOT NULL, admin_membership_id TEXT NOT NULL, company_id TEXT NOT NULL,
  reason TEXT NOT NULL, grants_json TEXT NOT NULL DEFAULT '[]', can_export INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL, expires_at TEXT NOT NULL, ended_at TEXT, end_reason TEXT, ip TEXT
);
CREATE INDEX IF NOT EXISTS ix_support_company ON support_sessions(company_id, started_at);
CREATE TABLE IF NOT EXISTS support_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, support_id TEXT NOT NULL, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  method TEXT, path TEXT, result TEXT NOT NULL CHECK (result IN ('allowed','denied','export')), label TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS ix_support_events ON support_events(support_id, at);

-- صلاحيات وصول موظفي الدعم للعملاء: كل العملاء، أو شركة محددة، أو فروع/مشاريع داخلها؛ مؤقتة أو مستمرة
CREATE TABLE IF NOT EXISTS support_access (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, company_id TEXT, branch_ids_json TEXT NOT NULL DEFAULT '[]', project_ids_json TEXT NOT NULL DEFAULT '[]',
  perms_json TEXT NOT NULL DEFAULT '[]', template TEXT, kind TEXT NOT NULL DEFAULT 'permanent' CHECK (kind IN ('temporary','permanent')), expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')), note TEXT,
  created_by TEXT, created_at TEXT NOT NULL, updated_by TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_support_access_user ON support_access(user_id, status);

-- سجل دخول المستخدمين: كل جهاز/دخول جلسة مستقلة لها رقم، مع IP والجهاز وآخر نشاط وسبب الانتهاء
CREATE TABLE IF NOT EXISTS login_sessions (
  id TEXT PRIMARY KEY, no TEXT NOT NULL, user_id TEXT NOT NULL, membership_id TEXT, company_id TEXT, role TEXT, branch_id TEXT,
  kind TEXT NOT NULL DEFAULT 'password', support_id TEXT, ip TEXT, user_agent TEXT, device TEXT, os TEXT, browser TEXT,
  started_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL, ended_at TEXT, end_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_login_sessions_company ON login_sessions(company_id, started_at);
CREATE INDEX IF NOT EXISTS ix_login_sessions_user ON login_sessions(user_id, started_at);
CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), email TEXT, user_id TEXT, company_id TEXT,
  method TEXT, result TEXT NOT NULL CHECK (result IN ('success','failed')), reason TEXT, ip TEXT, device TEXT, os TEXT, browser TEXT, login_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_login_attempts_at ON login_attempts(at);
-- نشاط المستخدم: كل إجراء يغيّر بيانات، مرتبط بجلسته، مع السجل المتأثر والقيم قبل/بعد
CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), login_id TEXT, user_id TEXT, company_id TEXT, role TEXT, support_id TEXT,
  action TEXT NOT NULL, category TEXT, entity TEXT, ref TEXT, summary TEXT, changes_json TEXT, items_json TEXT, items_count INTEGER, method TEXT, path TEXT
);
CREATE INDEX IF NOT EXISTS ix_activity_login ON activity_log(login_id, at);
CREATE INDEX IF NOT EXISTS ix_activity_company ON activity_log(company_id, at);

-- «مساعد فيول آب»: محادثات العملاء والناقلين، الرسائل، والتذاكر
CREATE TABLE IF NOT EXISTS chat_threads (
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL, user_id TEXT NOT NULL, membership_id TEXT, branch_id TEXT,
  context_type TEXT, context_id TEXT, context_label TEXT, ticket_id TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, user_read_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_chat_threads_user ON chat_threads(user_id, updated_at);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id TEXT NOT NULL, sender TEXT NOT NULL CHECK (sender IN ('user','bot','agent','system')),
  author_id TEXT, body TEXT, payload_json TEXT, intent TEXT, attachment_name TEXT, attachment_path TEXT, attachment_type TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_chat_messages_thread ON chat_messages(thread_id, id);
CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, thread_id TEXT NOT NULL, company_id TEXT NOT NULL, branch_id TEXT, user_id TEXT NOT NULL,
  category TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','waiting_customer','closed')),
  subject TEXT NOT NULL, summary TEXT, ref_type TEXT, ref_id TEXT, ref_label TEXT, live INTEGER NOT NULL DEFAULT 0,
  assigned_to TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, first_response_at TEXT, resolved_at TEXT, due_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_tickets_status ON support_tickets(status, created_at);
-- مقالات المساعدة المعتمدة التي يستند إليها المساعد
CREATE TABLE IF NOT EXISTS help_articles (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, keywords TEXT NOT NULL, audience TEXT NOT NULL DEFAULT 'all', link TEXT, link_label TEXT, approved INTEGER NOT NULL DEFAULT 1
);
-- عمليات استيراد Excel (للمساعد: سبب الرفض والصفوف المتأثرة وملف الأخطاء)
CREATE TABLE IF NOT EXISTS import_jobs (
  id TEXT PRIMARY KEY, no TEXT, company_id TEXT NOT NULL, user_id TEXT, kind TEXT NOT NULL, filename TEXT, total INTEGER, ok INTEGER, duplicate INTEGER, errors INTEGER,
  errors_json TEXT, status TEXT NOT NULL DEFAULT 'checked', created_at TEXT NOT NULL, committed_at TEXT, committed_count INTEGER
);
CREATE INDEX IF NOT EXISTS ix_import_jobs ON import_jobs(company_id, created_at);

-- حسابات فيول آب البنكية التي يحوّل لها العملاء لشحن المحفظة (يديرها الأدمن)
CREATE TABLE IF NOT EXISTS platform_bank_accounts (
  id TEXT PRIMARY KEY, bank_name TEXT NOT NULL, beneficiary TEXT NOT NULL, iban TEXT NOT NULL, account_no TEXT, swift TEXT, note TEXT,
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT
);

-- ===== التتبع (خدمة اختيارية لأصول محددة) =====
-- مزوّدو أجهزة التتبع: محوّل لكل مزوّد + سر للتحقق من مصدر البيانات
CREATE TABLE IF NOT EXISTS tracking_providers (
  key TEXT PRIMARY KEY, name TEXT NOT NULL, adapter TEXT NOT NULL, secret TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT, received INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0, note TEXT
);
CREATE TABLE IF NOT EXISTS tracking_devices (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT, serial TEXT NOT NULL, label TEXT, company_id TEXT,
  installed_at TEXT, stale_after_min INTEGER NOT NULL DEFAULT 15, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired')),
  last_contact_at TEXT, last_fix_at TEXT, last_lat REAL, last_lng REAL, last_speed REAL, last_heading REAL, last_accuracy REAL, last_extra_json TEXT,
  sim_json TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE (provider, serial)
);
-- تاريخ الربط: تبقى تحركات الجهاز منسوبة للأصل الصحيح بعد نقله أو استبداله
CREATE TABLE IF NOT EXISTS tracking_links (
  id TEXT PRIMARY KEY, device_id TEXT NOT NULL, target_type TEXT NOT NULL CHECK (target_type IN ('asset','tank','vehicle')), target_id TEXT NOT NULL, company_id TEXT NOT NULL,
  linked_from TEXT NOT NULL, linked_to TEXT, linked_by TEXT, unlinked_by TEXT, unlink_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_tlinks_device ON tracking_links(device_id, linked_from);
CREATE INDEX IF NOT EXISTS ix_tlinks_target ON tracking_links(target_type, target_id);
CREATE TABLE IF NOT EXISTS tracking_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, target_type TEXT, target_id TEXT, company_id TEXT,
  measured_at TEXT NOT NULL, received_at TEXT NOT NULL, lat REAL, lng REAL, valid INTEGER NOT NULL DEFAULT 1,
  speed_kmh REAL, heading REAL, accuracy_m REAL, ignition INTEGER, battery_pct REAL, engine_hours REAL, extra_json TEXT, msg_id TEXT,
  UNIQUE (device_id, measured_at)
);
CREATE INDEX IF NOT EXISTS ix_tpoints_target ON tracking_points(target_type, target_id, measured_at);
CREATE TABLE IF NOT EXISTS tracking_requests (
  id TEXT PRIMARY KEY, no TEXT NOT NULL, company_id TEXT NOT NULL, branch_id TEXT, requested_by TEXT, targets_json TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','active','rejected','cancelled')),
  created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT, decision_note TEXT
);
-- نطاقات جغرافية (دائرة): مشروع، مستودع، موقع تسليم، نقطة تحميل
CREATE TABLE IF NOT EXISTS geofences (
  id TEXT PRIMARY KEY, company_id TEXT, branch_id TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, ref_type TEXT, ref_id TEXT,
  lat REAL NOT NULL, lng REAL NOT NULL, radius_m INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS geofence_visits (
  id TEXT PRIMARY KEY, geofence_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, company_id TEXT, device_id TEXT,
  entered_at TEXT NOT NULL, exited_at TEXT, trip_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_gvisits ON geofence_visits(target_type, target_id, entered_at);
CREATE TABLE IF NOT EXISTS tracking_alert_rules (
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL, scope_type TEXT NOT NULL DEFAULT 'company' CHECK (scope_type IN ('company','branch','asset')), scope_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('geofence_enter','geofence_exit','stale','after_hours','speeding')), params_json TEXT NOT NULL DEFAULT '{}',
  cooldown_min INTEGER NOT NULL DEFAULT 30, notify_roles TEXT NOT NULL DEFAULT 'client_admin', active INTEGER NOT NULL DEFAULT 1, created_by TEXT
);
CREATE TABLE IF NOT EXISTS tracking_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id TEXT NOT NULL, rule_id TEXT, type TEXT NOT NULL, target_type TEXT, target_id TEXT, device_id TEXT,
  at TEXT NOT NULL, message TEXT NOT NULL, lat REAL, lng REAL, geofence_id TEXT, ack_by TEXT, ack_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_talerts ON tracking_alerts(company_id, at);

-- ===== العمليات التشغيلية: إيقاف الأصول والسائقين وإعادة تفعيلهم =====
-- صلاحيات كل مستخدم: الإجراءات (عرض/إيقاف/طلب تفعيل/اعتماد/موارد بشرية) ونطاقها (فروع وأصول محددة؛ الفارغ = كل نطاقه)
CREATE TABLE IF NOT EXISTS ops_grants (
  membership_id TEXT PRIMARY KEY, company_id TEXT NOT NULL,
  perms_json TEXT NOT NULL DEFAULT '[]', branch_ids_json TEXT NOT NULL DEFAULT '[]', targets_json TEXT NOT NULL DEFAULT '[]',
  updated_by TEXT, updated_at TEXT
);
-- أسباب الإيقاف التي تحددها الشركة ومسار اعتماد كل سبب
CREATE TABLE IF NOT EXISTS ops_reasons (
  id TEXT PRIMARY KEY, company_id TEXT NOT NULL,
  target TEXT NOT NULL CHECK (target IN ('equipment','driver')),
  kind TEXT NOT NULL CHECK (kind IN ('workshop','warehouse','accident','other','leave','hr_other')),
  name TEXT NOT NULL,
  blocks_fueling INTEGER NOT NULL DEFAULT 0,
  approver TEXT NOT NULL DEFAULT 'ops' CHECK (approver IN ('ops','hr','admin')),
  required_docs_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- سبب إيقاف مفتوح على أصل أو سائق (قد يكون على الأصل أكثر من سبب في نفس الوقت)
CREATE TABLE IF NOT EXISTS ops_holds (
  id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('asset','vehicle','driver')), target_id TEXT NOT NULL,
  reason_id TEXT NOT NULL, kind TEXT NOT NULL, reason_name TEXT NOT NULL,
  blocks_assign INTEGER NOT NULL DEFAULT 1, blocks_fueling INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL, expected_end TEXT,
  status TEXT NOT NULL CHECK (status IN ('scheduled','open','closed','cancelled')),
  details_json TEXT NOT NULL DEFAULT '{}', private INTEGER NOT NULL DEFAULT 0,
  affected_json TEXT,
  created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at TEXT, closed_by TEXT, close_request_id TEXT, cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_ops_holds_target ON ops_holds(target_type, target_id, status);
-- طلبات إعادة التفعيل (مثل طلبات الموافقة الأخرى: رقم، صاحب الطلب، السبب، المرفقات، جهة الاعتماد، الحالة)
CREATE TABLE IF NOT EXISTS ops_requests (
  id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL,
  target_type TEXT NOT NULL, target_id TEXT NOT NULL, hold_id TEXT NOT NULL,
  approver TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  requested_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_by TEXT, decided_at TEXT, decision_note TEXT
);
-- محاضر التسليم والاستلام (بالجوال) وتُربط تلقائيًا بسبب الإيقاف أو طلب التفعيل
CREATE TABLE IF NOT EXISTS ops_handovers (
  id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL,
  target_type TEXT NOT NULL, target_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  place TEXT, from_party TEXT NOT NULL, to_party TEXT NOT NULL, condition TEXT, meter_value REAL,
  at TEXT NOT NULL, lat REAL, lng REAL, note TEXT,
  hold_id TEXT, request_id TEXT,
  created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- مرفقات العمليات (صور، تقرير صيانة، محضر، مستندات جاهزية، مرفقات موارد بشرية)
CREATE TABLE IF NOT EXISTS ops_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id TEXT NOT NULL,
  owner_type TEXT CHECK (owner_type IN ('hold','request','handover')), owner_id TEXT,
  file_id TEXT NOT NULL, kind TEXT NOT NULL, private INTEGER NOT NULL DEFAULT 0,
  created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS ix_ops_files_owner ON ops_files(owner_type, owner_id);
CREATE TABLE IF NOT EXISTS ops_settings (company_id TEXT PRIMARY KEY, settings_json TEXT NOT NULL DEFAULT '{}', updated_by TEXT, updated_at TEXT);
-- إقرار الجوال الإلكتروني لاستلام رمز شريحة الوقود (لا يُخزّن الرمز السري إطلاقًا)
CREATE TABLE IF NOT EXISTS phone_consents (
  id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL,
  employee_type TEXT NOT NULL CHECK (employee_type IN ('member','driver')), employee_id TEXT NOT NULL, employee_name TEXT NOT NULL,
  phone TEXT NOT NULL, token TEXT NOT NULL UNIQUE, text_version TEXT NOT NULL, text_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked','expired')),
  requested_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  accepted_at TEXT, ip TEXT, device TEXT, revoked_at TEXT, revoked_by TEXT, revoke_reason TEXT
);

-- ===== العُهد والطلبات والموافقات (cx) =====
CREATE TABLE IF NOT EXISTS cx_people (membership_id TEXT PRIMARY KEY, company_id TEXT NOT NULL, manager_membership_id TEXT, employee_no TEXT, department TEXT, job_title TEXT, status TEXT NOT NULL DEFAULT 'active');
CREATE TABLE IF NOT EXISTS cx_grants (membership_id TEXT PRIMARY KEY, company_id TEXT NOT NULL, perms_json TEXT NOT NULL DEFAULT '[]', warehouse_ids_json TEXT NOT NULL DEFAULT '[]', updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS cx_settings (company_id TEXT PRIMARY KEY, settings_json TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS cx_delegations (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, from_membership_id TEXT NOT NULL, to_membership_id TEXT NOT NULL, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, reason TEXT, active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS cx_flows (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, req_type TEXT NOT NULL, name TEXT NOT NULL, branch_id TEXT, project_id TEXT, min_amount_halalas INTEGER, max_amount_halalas INTEGER, steps_json TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS cx_warehouses (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, branch_id TEXT, project_id TEXT, keeper_membership_id TEXT, active INTEGER NOT NULL DEFAULT 1, UNIQUE (company_id, code));
CREATE TABLE IF NOT EXISTS cx_items (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'حبة', category TEXT NOT NULL DEFAULT 'part', tracking TEXT NOT NULL DEFAULT 'qty' CHECK (tracking IN ('qty','serial')), min_qty REAL NOT NULL DEFAULT 0, unit_cost_halalas INTEGER NOT NULL DEFAULT 0, qr_token TEXT UNIQUE, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE (company_id, code));
CREATE TABLE IF NOT EXISTS cx_stock (warehouse_id TEXT NOT NULL, item_id TEXT NOT NULL, qty REAL NOT NULL DEFAULT 0 CHECK (qty >= 0), bin TEXT, PRIMARY KEY (warehouse_id, item_id));
CREATE TABLE IF NOT EXISTS cx_serials (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, item_id TEXT NOT NULL, serial TEXT NOT NULL, warehouse_id TEXT, status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock','issued','installed','returned','scrapped')), target_type TEXT, target_id TEXT, work_order_id TEXT, qr_token TEXT UNIQUE, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE (company_id, item_id, serial));
CREATE TABLE IF NOT EXISTS cx_moves (id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('receive','issue','transfer','return','count')), item_id TEXT NOT NULL, serial_id TEXT,
  from_warehouse_id TEXT, to_warehouse_id TEXT, qty REAL NOT NULL, before_qty REAL, after_qty REAL, unit_cost_halalas INTEGER, total_cost_halalas INTEGER,
  target_type TEXT, target_id TEXT, work_order_id TEXT, request_id TEXT, request_line_id TEXT, note TEXT, op_key TEXT UNIQUE,
  by_user TEXT, received_by TEXT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS ix_cx_moves_item ON cx_moves(item_id, at);
CREATE TABLE IF NOT EXISTS cx_assets (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, serial TEXT,
  branch_id TEXT, project_id TEXT, location TEXT, warehouse_id TEXT,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','assigned','maintenance','lost','damaged','review','retired')),
  holder_type TEXT CHECK (holder_type IN ('employee','project')), holder_id TEXT, condition TEXT, accessories TEXT, value_halalas INTEGER, qr_token TEXT UNIQUE,
  due_back_on TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), import_batch TEXT, UNIQUE (company_id, code));
CREATE TABLE IF NOT EXISTS cx_asset_moves (id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL, asset_id TEXT NOT NULL,
  kind TEXT NOT NULL, from_holder_type TEXT, from_holder_id TEXT, to_holder_type TEXT, to_holder_id TEXT,
  handed_by TEXT, received_by TEXT, status_before TEXT, status_after TEXT, condition_before TEXT, condition_after TEXT, accessories TEXT, note TEXT,
  request_id TEXT, confirm_status TEXT CHECK (confirm_status IN ('pending','confirmed','disputed')), confirmed_at TEXT, dispute_note TEXT, review_result TEXT,
  by_user TEXT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS ix_cx_am_asset ON cx_asset_moves(asset_id, at);
CREATE TABLE IF NOT EXISTS cx_files (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id TEXT NOT NULL, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL, file_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'photo', created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS ix_cx_files ON cx_files(owner_type, owner_id);
CREATE TABLE IF NOT EXISTS work_orders (id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL, target_type TEXT NOT NULL, target_id TEXT NOT NULL, title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')), opened_by TEXT, opened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), closed_at TEXT, closed_by TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS cx_requests (id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL, type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','returned','rejected','approved','partially_fulfilled','fulfilled','completed','cancelled')),
  requester_membership_id TEXT NOT NULL, requester_user_id TEXT NOT NULL, branch_id TEXT, project_id TEXT,
  asset_id TEXT, target_type TEXT, target_id TEXT, work_order_id TEXT, warehouse_id TEXT, to_warehouse_id TEXT, to_membership_id TEXT, contract_id TEXT,
  title TEXT NOT NULL, reason TEXT, amount_halalas INTEGER NOT NULL DEFAULT 0, supplier TEXT, data_json TEXT NOT NULL DEFAULT '{}',
  flow_id TEXT, steps_json TEXT NOT NULL DEFAULT '[]', step INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1,
  step_since TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT, approved_at TEXT, fulfilled_at TEXT, completed_at TEXT);
CREATE TABLE IF NOT EXISTS cx_request_lines (id TEXT PRIMARY KEY, request_id TEXT NOT NULL, item_id TEXT, description TEXT NOT NULL, qty REAL NOT NULL CHECK (qty > 0), qty_done REAL NOT NULL DEFAULT 0, unit_cost_halalas INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cx_decisions (id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL, step INTEGER NOT NULL, revision INTEGER NOT NULL, step_label TEXT,
  decision TEXT NOT NULL CHECK (decision IN ('approve','reject','return','comment')), user_id TEXT NOT NULL, membership_id TEXT, on_behalf_membership_id TEXT, comment TEXT, version_id TEXT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS cx_events (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id TEXT NOT NULL, request_id TEXT, contract_id TEXT, action TEXT NOT NULL, user_id TEXT, data_json TEXT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS cx_contracts (id TEXT PRIMARY KEY, no TEXT NOT NULL UNIQUE, company_id TEXT NOT NULL, title TEXT NOT NULL, supplier TEXT NOT NULL, supplier_email TEXT, project_id TEXT, branch_id TEXT, scope TEXT,
  value_halalas INTEGER NOT NULL DEFAULT 0, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('approved','sent','signed','active','expired','terminated','renewed')),
  parent_contract_id TEXT, request_id TEXT, approved_version_id TEXT, signed_at TEXT, signer_name TEXT, sign_proof_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS cx_contract_versions (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, request_id TEXT, contract_id TEXT, version INTEGER NOT NULL, file_id TEXT NOT NULL, sha256 TEXT NOT NULL, note TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS cx_contract_sends (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, contract_id TEXT NOT NULL, version_id TEXT NOT NULL, channel TEXT NOT NULL, recipient TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','opened','signed','revoked')), sent_by TEXT, sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), opened_at TEXT, signed_at TEXT, signer_name TEXT, signer_title TEXT, ip TEXT, device TEXT);

-- ===== الأمان: التحقق بخطوتين =====
CREATE TABLE IF NOT EXISTS user_2fa (user_id TEXT PRIMARY KEY, secret_enc TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, enabled_at TEXT, recovery_json TEXT NOT NULL DEFAULT '[]', last_step INTEGER, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS login_challenges (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, membership_id TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
-- ===== لوحة الطوارئ =====
CREATE TABLE IF NOT EXISTS platform_flags (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS job_runs (name TEXT PRIMARY KEY, label TEXT, interval_s INTEGER, last_start TEXT, last_end TEXT, last_ok TEXT, last_error TEXT, last_error_at TEXT, runs INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0, last_ms INTEGER);
CREATE TABLE IF NOT EXISTS server_errors (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), method TEXT, path TEXT, status INTEGER, message TEXT, stack TEXT, user_id TEXT, company_id TEXT);
CREATE INDEX IF NOT EXISTS ix_server_errors_at ON server_errors(at);
-- ===== القنوات: واتساب والإيميل =====
CREATE TABLE IF NOT EXISTS integrations (key TEXT PRIMARY KEY, config_enc TEXT, enabled INTEGER NOT NULL DEFAULT 0, updated_by TEXT, updated_at TEXT, last_test_at TEXT, last_test_ok INTEGER, last_test_msg TEXT);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, company_id TEXT, user_id TEXT, channel TEXT NOT NULL CHECK (channel IN ('whatsapp','email')), to_addr TEXT NOT NULL, subject TEXT, body TEXT NOT NULL, link TEXT, category TEXT, action_link_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','delivered','read','failed','simulated')), provider_id TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0,
  not_before TEXT, source_key TEXT UNIQUE, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), sent_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_messages_status ON messages(status, not_before);
CREATE TABLE IF NOT EXISTS notify_prefs (user_id TEXT PRIMARY KEY, email INTEGER NOT NULL DEFAULT 1, whatsapp INTEGER NOT NULL DEFAULT 0, whatsapp_phone TEXT, categories_json TEXT NOT NULL DEFAULT '{}', quiet INTEGER NOT NULL DEFAULT 1, updated_at TEXT);
CREATE TABLE IF NOT EXISTS action_links (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, membership_id TEXT NOT NULL, company_id TEXT NOT NULL, kind TEXT NOT NULL, ref_id TEXT NOT NULL, revision INTEGER, step INTEGER,
  expires_at TEXT NOT NULL, used_at TEXT, used_result TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
-- ===== الذكاء الاصطناعي =====
CREATE TABLE IF NOT EXISTS ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), feature TEXT NOT NULL, company_id TEXT, engine TEXT NOT NULL, ok INTEGER NOT NULL, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL NOT NULL DEFAULT 0, ms INTEGER, error TEXT);
CREATE INDEX IF NOT EXISTS ix_ai_usage_at ON ai_usage(at);
CREATE TABLE IF NOT EXISTS ticket_ai (ticket_id TEXT PRIMARY KEY, summary TEXT, suggested_reply TEXT, priority TEXT, reasons TEXT, engine TEXT, updated_at TEXT);
-- ===== طوابير العمل اليدوي =====
CREATE TABLE IF NOT EXISTS queue_claims (kind TEXT NOT NULL, ref_id TEXT NOT NULL, user_id TEXT NOT NULL, claimed_at TEXT NOT NULL, PRIMARY KEY (kind, ref_id));
-- ===== النمو: الكوبونات والإحالة والتفعيل =====
CREATE TABLE IF NOT EXISTS promo_codes (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('percent','fixed')), value INTEGER NOT NULL, max_uses INTEGER, first_order_only INTEGER NOT NULL DEFAULT 0,
  expires_on TEXT, note TEXT, marketer TEXT, active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS promo_redemptions (id TEXT PRIMARY KEY, promo_id TEXT, referral_id TEXT, company_id TEXT NOT NULL, order_id TEXT NOT NULL, invoice_id TEXT, discount_halalas INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','applied','cancelled')), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS referrals (id TEXT PRIMARY KEY, referrer_company_id TEXT NOT NULL, invitee_company_id TEXT NOT NULL UNIQUE, code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','qualified','rewarded','cancelled')), reward_halalas INTEGER, reward_pct INTEGER, qualified_at TEXT, reward_due_at TEXT, rewarded_at TEXT, cancel_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS activation_reminders (company_id TEXT NOT NULL, stage TEXT NOT NULL, step TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (company_id, stage, step));
-- زيارات روابط الدعوة واستهلاك خصم الداعي (خصم يتجمّع على الدفعات القادمة)
CREATE TABLE IF NOT EXISTS referral_visits (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, visitor TEXT, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE (code, visitor));
CREATE TABLE IF NOT EXISTS referral_uses (id TEXT PRIMARY KEY, company_id TEXT NOT NULL, invoice_id TEXT NOT NULL UNIQUE, pct INTEGER NOT NULL, discount_halalas INTEGER NOT NULL, at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
